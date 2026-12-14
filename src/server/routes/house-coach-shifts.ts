// src/server/routes/house-coach-shifts.ts
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { type DocumentData, type Firestore, type Transaction } from "@/server/firebase/firestore";
import { getAdminDb, requireAdmin } from "@/server/firebase/admin";
import { buildHouseCoachShiftAuditLog } from "@/domain/audit/auditLog";
import { monthKeysFromCurrentAndPrevious, monthKeysFromDates, queueReportSourceBumps } from "@/server/cache/reportCache";
import { consumeMutationRateLimit } from "@/server/security/rateLimit";
import { checkWorkerOverlap, type TimeSlot } from "@/domain/schedule/overlap";
import { hasRole } from "@/domain/access/roles";
import { chunkForInQuery } from "@/domain/shared/inQueryChunk";
import { isValidFirestoreDocumentId } from "@/domain/shared/documentId";
import { shiftDate, weekKey } from "@/domain/shared/dateHelpers";
import {
  validateShiftInput,
  dayTypeOf,
  type HouseCoachShiftInput,
} from "@/domain/coach/houseCoachValidation";
import { assertCoachWeeklyHourLimit } from "@/domain/coach/coachAutoRoster";
import { houseCoachSaveWriteCount } from "@/domain/coach/houseCoachWriteCost";
import type { HouseCoachShift } from "@/types";
import { MAX_WRITE_BATCH_ITEMS } from "@/domain/shared/batchLimits";
import { assertUniqueIds, parseIdArray, parseIdBatch } from "@/server/http/requestParams";
import {
  acquireMutationLocks, collectCoachWeekLockIds, collectDateLockIds, releaseMutationLocks, retryClosedTransaction,
} from "@/server/schedules/scheduleTransaction";
import { assertScheduleTransactionWrites } from "@/server/schedules/scheduleRequestGuards";
import { normalizeScheduleMutationError } from "@/server/http/scheduleMutationErrorStatus";
import { meterRoute } from "@/server/firebase/readMeter";

function mapShiftDoc(doc: { id: string; data(): DocumentData | undefined }): HouseCoachShift {
  return { id: doc.id, ...doc.data() } as HouseCoachShift;
}

/** POST의 선택 필드 `deleteIds` — 없으면 빈 목록, 배열이 아니거나 형식이 틀리거나 중복이면 배치 전체를 거부한다. */
function readDeleteIds(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error("invalid-house-coach-shift-batch");
  const ids = parseIdArray(value, "invalid-house-coach-shift-batch", isValidFirestoreDocumentId);
  assertUniqueIds(ids, "invalid-house-coach-shift-batch");
  return ids;
}

/**
 * POST 본문의 저장 항목과 지울 근무.
 * 연차 자동배치는 "연차 낸 코치의 원래 근무 삭제 + 연차 표시·대체 저장"을 이 한 요청(한 트랜잭션)으로
 * 보낸다(A2-003). 삭제를 따로 보내면 뒤의 저장이 주 52시간 등으로 거부됐을 때 삭제만 남아 근무표에
 * 빈칸이 생긴다. 지울 근무는 같은 날 연차 표시와 충돌하므로 저장 검사 전에 계획에서 뺀다.
 */
function readShiftBatch(body: Record<string, unknown>): { items: HouseCoachShiftInput[]; deleteIds: string[] } {
  const rawItems: unknown[] = Array.isArray(body.items) ? body.items : [];
  const deleteIds = readDeleteIds(body.deleteIds);
  if (rawItems.length === 0 || rawItems.length + deleteIds.length > MAX_WRITE_BATCH_ITEMS) {
    throw new Error("invalid-house-coach-shift-batch");
  }
  const items = rawItems.map(validateShiftInput);
  // 같은 문서를 고치면서 지우는 요청은 뜻이 모호하다.
  if (items.some((item) => item.id && deleteIds.includes(item.id))) throw new Error("invalid-house-coach-shift-batch");
  return { items, deleteIds };
}

/** 관련 코치의 [from, to] 주거코치 근무 — 청크마다 차례로 읽는다. */
async function readCoachShiftsInRange(
  transaction: Transaction, db: Firestore, coachIds: string[], from: string, to: string,
): Promise<HouseCoachShift[]> {
  const found = new Map<string, HouseCoachShift>();
  for (const chunk of chunkForInQuery(coachIds)) {
    const snap = await transaction.get(
      db.collection("houseCoachShifts").where("coachId", "in", chunk).where("date", ">=", from).where("date", "<=", to),
    );
    snap.docs.forEach((doc) => found.set(doc.id, mapShiftDoc(doc)));
  }
  return [...found.values()];
}

export async function POST(request: NextRequest) {
  meterRoute("POST /api/house-coach-shifts");
  try {
    // 주거코치 근무표는 관리자 전용이다(사회복지사·지원인력은 조회만).
    const editor = await requireAdmin(request.headers.get("authorization"));
    const { items, deleteIds } = readShiftBatch(await readJsonBody(request));
    const db = getAdminDb();
    const now = new Date().toISOString();
    await consumeMutationRateLimit(db, editor.uid, now);
    const currentDates = items.map((item) => item.date);

    await db.runTransaction(retryClosedTransaction(async (transaction) => {
      const updateRefs = items
        .filter((item): item is HouseCoachShiftInput & { id: string } => Boolean(item.id))
        .map((item) => db.collection("houseCoachShifts").doc(item.id));
      const updateSnaps = updateRefs.length ? await transaction.getAll(...updateRefs) : [];
      if (updateSnaps.some((snap) => !snap.exists)) throw new Error("house-coach-shift-not-found");
      const existingById = new Map(updateSnaps.map((snap) => [snap.id, mapShiftDoc(snap)]));
      const previousDates = [...existingById.values()].map((shift) => shift.date);

      // 지울 근무 — DELETE와 같이 없으면 전체 거부(다른 화면이 먼저 지웠으면 계획이 낡은 것이다).
      const deleteRefs = deleteIds.map((id) => db.collection("houseCoachShifts").doc(id));
      const deleteSnaps = deleteRefs.length ? await transaction.getAll(...deleteRefs) : [];
      if (deleteSnaps.some((snap) => !snap.exists)) throw new Error("house-coach-shift-not-found");
      const deletedShifts = deleteSnaps.map(mapShiftDoc);

      const coachRefs = [...new Set(items.map((item) => item.coachId))]
        .map((id) => db.collection("users").doc(id));
      const coachSnaps = coachRefs.length ? await transaction.getAll(...coachRefs) : [];
      const coaches = new Map(coachSnaps
        .filter((snap) => snap.exists)
        .map((snap) => [snap.id, snap.data()]));

      // 커밋 전 쓰기 수(E9) — 넘으면 불투명한 500 대신 409. 식은 근무표 가져오기의 묶음 나누기와 같은 `houseCoachSaveWriteCount`.
      assertScheduleTransactionWrites(houseCoachSaveWriteCount({
        saves: items, previous: [...existingById.values()], deleted: deletedShifts,
      }));
      // schedules 라우트와 같은 date-* 락을 읽어 두 컬렉션의 동시 쓰기를 직렬화한다.
      // (겸직 이중배정 검사는 상대 컬렉션 쿼리에 의존하므로, 공유 락 없이는 동시
      // 커밋되는 신규 문서를 서로 볼 수 없는 레이스 창이 생긴다.) 같은 코치·같은 주의 다른 날끼리는 주 락으로(E39 ⑤).
      const lockRefs = await acquireMutationLocks(transaction, db, [
        ...collectDateLockIds([...items, ...existingById.values(), ...deletedShifts]),
        ...collectCoachWeekLockIds(items),
      ]);

      // 전날 시작한 야간 근무가 오늘로 이어질 수 있으므로 조회 범위는 항상 ±1일로 넓힌다.
      const allDates = [...items, ...existingById.values()].map((item) => item.date).sort();
      const from = shiftDate(allDates[0], -1);
      const to = shiftDate(allDates.at(-1)!, 1);
      // 하루 유형 충돌·시간 겹침·주 52시간은 모두 "같은 코치" 안에서만 성립하므로
      // 조직 전체를 읽지 않고 이번 변경에 관련된 코치로 좁힌다(검증 결과 동일).
      const scopeCoachIds = [...new Set(
        [...items, ...existingById.values()].map((item) => item.coachId).filter(Boolean),
      )];

      let plannedShifts = await readCoachShiftsInRange(transaction, db, scopeCoachIds, from, to);

      // API 직접 저장도 자동배치와 같은 월~일 52시간 상한을 강제한다.
      const weeklyFrom = weekKey(allDates[0]);
      const weeklyTo = shiftDate(weekKey(allDates.at(-1)!), 6);
      let weeklyPlannedShifts = await readCoachShiftsInRange(transaction, db, scopeCoachIds, weeklyFrom, weeklyTo);

      // 겸직(주거코치 + 지원인력) 이중배정 방지: 같은 사람(coachId == workerId)의
      // 지원인력 근무(schedules)와 시간이 겹치는지 교차 검사한다.
      // 해당 코치 본인의 지원인력 근무만 필요하므로 workerId로 좁혀 읽는다.
      const scheduleDocs = new Map<string, DocumentData>();
      for (const chunk of chunkForInQuery(scopeCoachIds)) {
        const snap = await transaction.get(
          db.collection("schedules")
            .where("workerId", "in", chunk)
            .where("date", ">=", from).where("date", "<=", to),
        );
        snap.docs.forEach((doc) => scheduleDocs.set(doc.id, doc.data()));
      }
      const scheduleSlots: TimeSlot[] = [...scheduleDocs].map(([docId, data]) => {
        return {
          date: data.date,
          startTime: data.startTime,
          endTime: data.endTime,
          isOvernightEnd: data.isOvernightEnd ?? false,
          workerId: data.workerId,
          clientId: data.clientId,
          id: `schedule:${docId}`,
        };
      });

      // 읽기가 모두 끝난 뒤(트랜잭션 규칙) 지운다. 지운 근무는 이후 하루 유형·겹침·주 52시간 판정에서 빠진다.
      const deletedIds = new Set(deleteIds);
      plannedShifts = plannedShifts.filter((shift) => !deletedIds.has(shift.id));
      weeklyPlannedShifts = weeklyPlannedShifts.filter((shift) => !deletedIds.has(shift.id));
      deletedShifts.forEach((shift, index) => {
        transaction.delete(deleteRefs[index]);
        transaction.set(db.collection("auditLogs").doc(), buildHouseCoachShiftAuditLog({
          action: "houseCoachShift.delete",
          actor: { ...editor, role: "admin" },
          shift,
          timestamp: now,
        }));
      });

      for (const item of items) {
        const existing = item.id ? existingById.get(item.id) : undefined;
        const coach = coaches.get(item.coachId);
        if (!coach || !hasRole(coach, "coach") || !coach.isActive) throw new Error("invalid-coach");

        plannedShifts = plannedShifts.filter((shift) => shift.id !== item.id);
        weeklyPlannedShifts = weeklyPlannedShifts.filter((shift) => shift.id !== item.id);
        const dayType = dayTypeOf(item);

        // 같은 코치·같은 날의 하루 유형 충돌: 마커는 1건만, 주휴/연차 날에는 근무 시작 불가.
        // (교육·회의는 같은 날 근무와 공존 가능 — 근무 전 교육 등)
        const sameDay = plannedShifts.filter(
          (shift) => shift.coachId === item.coachId && shift.date === item.date,
        );
        const conflicts = dayType === "work"
          ? sameDay.some((shift) => {
            const type = dayTypeOf(shift);
            return type === "weeklyRest" || type === "annualLeave";
          })
          : sameDay.some((shift) => {
            const type = dayTypeOf(shift);
            if (type !== "work") return true; // 마커 중복
            return dayType === "weeklyRest" || dayType === "annualLeave"; // 근무일에 주휴/연차 지정
          });
        if (conflicts) throw new Error("house-coach-day-conflict");

        // 시간 겹침 검사는 실제 근무만 대상 — 마커는 시간이 없다.
        if (dayType === "work") {
          const newSlot = {
            id: item.id,
            date: item.date,
            startTime: item.startTime,
            endTime: item.endTime,
            isOvernightEnd: item.isOvernightEnd,
            workerId: item.coachId,
            clientId: "house-coach",
          };
          const existingSlots = plannedShifts
            .filter((shift) => dayTypeOf(shift) === "work")
            .map((shift) => ({
              id: shift.id,
              date: shift.date,
              startTime: shift.startTime,
              endTime: shift.endTime,
              isOvernightEnd: shift.isOvernightEnd,
              workerId: shift.coachId,
              clientId: "house-coach",
            }));
          if (checkWorkerOverlap(newSlot, [...existingSlots, ...scheduleSlots]).hasOverlap) {
            throw new Error("house-coach-shift-overlap");
          }
        }

        const ref = item.id ? db.collection("houseCoachShifts").doc(item.id) : db.collection("houseCoachShifts").doc();
        const data = {
          coachId: item.coachId,
          coachName: coach.name,
          date: item.date,
          ...(dayType !== "work" && { dayType }),
          startTime: item.startTime,
          endTime: item.endTime,
          isOvernightEnd: item.isOvernightEnd,
          ...(typeof item.shiftCode === "string" && { shiftCode: item.shiftCode }),
          ...(typeof item.breakMinutes === "number" && { breakMinutes: item.breakMinutes }),
          ...(typeof item.nightBreakMinutes === "number" && { nightBreakMinutes: item.nightBreakMinutes }),
          ...(typeof item.educationMinutes === "number" && { educationMinutes: item.educationMinutes }),
          note: item.note,
          createdBy: existing?.createdBy ?? editor.uid,
          updatedBy: editor.uid,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        };
        transaction.set(ref, data);
        const plannedShift = { id: ref.id, ...data };
        plannedShifts.push(plannedShift);
        weeklyPlannedShifts.push(plannedShift);
        if (dayType === "work") {
          assertCoachWeeklyHourLimit(weeklyPlannedShifts, item.coachId, item.date);
        }
        transaction.set(db.collection("auditLogs").doc(), buildHouseCoachShiftAuditLog({
          action: existing ? "houseCoachShift.update" : "houseCoachShift.create",
          actor: { ...editor, role: "admin" },
          shift: plannedShift,
          timestamp: now,
        }));
      }

      // 락 문서는 읽기+삭제로만 쓰여 경쟁 트랜잭션을 재시도시키고, 누적을 방지한다.
      releaseMutationLocks(transaction, lockRefs);
      queueReportSourceBumps(
        transaction,
        db,
        "houseCoachShifts",
        monthKeysFromCurrentAndPrevious(currentDates, [...previousDates, ...deletedShifts.map((shift) => shift.date)]),
        now,
      );
    }));

    return NextResponse.json({ success: true });
  } catch (error) {
    // 근무 저장과 같은 date-* 락 — 경합이 SDK 재시도를 넘기면 409 `schedule-busy`(사용자가 직접 다시 시도한다).
    return apiErrorResponse(normalizeScheduleMutationError(error));
  }
}

export async function DELETE(request: NextRequest) {
  meterRoute("DELETE /api/house-coach-shifts");
  try {
    // 주거코치 근무표는 관리자 전용이다(사회복지사·지원인력은 조회만).
    const editor = await requireAdmin(request.headers.get("authorization"));
    const body = await readJsonBody(request);
    const ids = parseIdBatch(body, "invalid-house-coach-shift-batch", isValidFirestoreDocumentId);
    const db = getAdminDb();
    const now = new Date().toISOString();
    await consumeMutationRateLimit(db, editor.uid, now);

    const deletedDates: string[] = [];
    await db.runTransaction(retryClosedTransaction(async (transaction) => {
      const refs = ids.map((id) => db.collection("houseCoachShifts").doc(id));
      const snaps = await transaction.getAll(...refs);
      if (snaps.some((snap) => !snap.exists)) throw new Error("house-coach-shift-not-found");
      const shifts = snaps.map(mapShiftDoc);
      deletedDates.splice(0, deletedDates.length, ...shifts.map((shift) => shift.date));
      assertScheduleTransactionWrites(houseCoachSaveWriteCount({ saves: [], deleted: shifts }));

      // POST와 같은 date-* 락을 잡는다. DELETE만 락이 없으면 삭제 중인 근무를
      // /api/schedules POST가 그대로 읽어 정상 저장을 겹침으로 거부할 수 있다.
      const lockRefs = await acquireMutationLocks(transaction, db, collectDateLockIds(shifts));

      shifts.forEach((shift, index) => {
        transaction.delete(refs[index]);
        transaction.set(db.collection("auditLogs").doc(), buildHouseCoachShiftAuditLog({
          action: "houseCoachShift.delete",
          actor: { ...editor, role: "admin" },
          shift,
          timestamp: now,
        }));
      });
      releaseMutationLocks(transaction, lockRefs);
      queueReportSourceBumps(transaction, db, "houseCoachShifts", monthKeysFromDates(deletedDates), now);
    }));

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(normalizeScheduleMutationError(error));
  }
}
