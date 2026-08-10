import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { type DocumentData } from "@/server/firebase/firestore";
import { getAdminDb, requireAdmin } from "@/server/firebase/admin";
import { buildHouseCoachShiftAuditLog } from "@/domain/audit/auditLog";
import { monthKeysFromCurrentAndPrevious, monthKeysFromDates, queueReportSourceBumps } from "@/server/cache/reportCache";
import { consumeMutationRateLimit } from "@/server/security/rateLimit";
import { checkWorkerOverlap, type TimeSlot } from "@/domain/schedule/overlap";
import { hasRole } from "@/domain/access/roles";
import { chunkForInQuery } from "@/domain/shared/inQueryChunk";
import { isValidFirestoreDocumentId } from "@/domain/schedule/scheduleMutation";
import { shiftDate, occupiedDates } from "@/domain/shared/dateHelpers";
import { validateShiftInput, dayTypeOf, type HouseCoachShiftInput } from "@/domain/coach/houseCoachValidation";
import { assertCoachWeeklyHourLimit, weekKey } from "@/domain/coach/coachAutoRoster";
import type { HouseCoachShift } from "@/types";

export const runtime = "nodejs";

function mapShiftDoc(doc: { id: string; data(): DocumentData | undefined }): HouseCoachShift {
  return { id: doc.id, ...doc.data() } as HouseCoachShift;
}

export async function POST(request: NextRequest) {
  try {
    // 주거코치 근무표는 관리자 전용이다(사회복지사·지원인력은 조회만).
    const editor = await requireAdmin(request.headers.get("authorization"));
    const body = await readJsonBody(request);
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > 200) throw new Error("invalid-house-coach-shift-batch");
    const items: HouseCoachShiftInput[] = rawItems.map(validateShiftInput);
    const db = getAdminDb();
    const now = new Date().toISOString();
    await consumeMutationRateLimit(db, editor.uid, now);
    const currentDates = items.map((item) => item.date);

    await db.runTransaction(async (transaction) => {
      const updateRefs = items
        .filter((item): item is HouseCoachShiftInput & { id: string } => Boolean(item.id))
        .map((item) => db.collection("houseCoachShifts").doc(item.id));
      const updateSnaps = updateRefs.length ? await transaction.getAll(...updateRefs) : [];
      if (updateSnaps.some((snap) => !snap.exists)) throw new Error("house-coach-shift-not-found");
      const existingById = new Map(updateSnaps.map((snap) => [snap.id, mapShiftDoc(snap)]));
      const previousDates = [...existingById.values()].map((shift) => shift.date);

      const coachRefs = [...new Set(items.map((item) => item.coachId))]
        .map((id) => db.collection("users").doc(id));
      const coachSnaps = coachRefs.length ? await transaction.getAll(...coachRefs) : [];
      const coaches = new Map(coachSnaps
        .filter((snap) => snap.exists)
        .map((snap) => [snap.id, snap.data()]));

      // schedules 라우트와 같은 date-* 락을 읽어 두 컬렉션의 동시 쓰기를 직렬화한다.
      // (겸직 이중배정 검사는 상대 컬렉션 쿼리에 의존하므로, 공유 락 없이는 동시
      // 커밋되는 신규 문서를 서로 볼 수 없는 레이스 창이 생긴다.)
      const lockIds = new Set<string>();
      [...items, ...existingById.values()].forEach((item) => {
        occupiedDates(item).forEach((date) => lockIds.add(`date-${date}`));
      });
      const lockRefs = [...lockIds].map((id) => db.collection("scheduleMutationLocks").doc(id));
      if (lockRefs.length) await transaction.getAll(...lockRefs);

      // 전날 시작한 야간 근무가 오늘로 이어질 수 있으므로 조회 범위는 항상 ±1일로 넓힌다.
      const allDates = [...items, ...existingById.values()].map((item) => item.date).sort();
      const from = shiftDate(allDates[0], -1);
      const to = shiftDate(allDates.at(-1)!, 1);
      // 하루 유형 충돌·시간 겹침·주 52시간은 모두 "같은 코치" 안에서만 성립하므로
      // 조직 전체를 읽지 않고 이번 변경에 관련된 코치로 좁힌다(검증 결과 동일).
      const scopeCoachIds = [...new Set(
        [...items, ...existingById.values()].map((item) => item.coachId).filter(Boolean),
      )];

      const conflictDocs = new Map<string, HouseCoachShift>();
      for (const chunk of chunkForInQuery(scopeCoachIds)) {
        const snap = await transaction.get(
          db.collection("houseCoachShifts")
            .where("coachId", "in", chunk)
            .where("date", ">=", from).where("date", "<=", to),
        );
        snap.docs.forEach((doc) => conflictDocs.set(doc.id, mapShiftDoc(doc)));
      }
      let plannedShifts = [...conflictDocs.values()];

      // API 직접 저장도 자동배치와 같은 월~일 52시간 상한을 강제한다.
      const weeklyFrom = weekKey(allDates[0]);
      const weeklyTo = shiftDate(weekKey(allDates.at(-1)!), 6);
      const weeklyDocs = new Map<string, HouseCoachShift>();
      for (const chunk of chunkForInQuery(scopeCoachIds)) {
        const snap = await transaction.get(
          db.collection("houseCoachShifts")
            .where("coachId", "in", chunk)
            .where("date", ">=", weeklyFrom).where("date", "<=", weeklyTo),
        );
        snap.docs.forEach((doc) => weeklyDocs.set(doc.id, mapShiftDoc(doc)));
      }
      let weeklyPlannedShifts = [...weeklyDocs.values()];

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
      lockRefs.forEach((ref) => transaction.delete(ref));
      queueReportSourceBumps(
        transaction,
        db,
        "houseCoachShifts",
        monthKeysFromCurrentAndPrevious(currentDates, previousDates),
        now,
      );
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    // 주거코치 근무표는 관리자 전용이다(사회복지사·지원인력은 조회만).
    const editor = await requireAdmin(request.headers.get("authorization"));
    const body = await readJsonBody(request);
    const rawIds: unknown[] = Array.isArray(body.ids) ? body.ids : [];
    const ids = rawIds.filter((id): id is string => typeof id === "string");
    if (ids.length !== rawIds.length || ids.length === 0 || ids.length > 200 || ids.some((id) => !isValidFirestoreDocumentId(id))) {
      throw new Error("invalid-house-coach-shift-batch");
    }
    const db = getAdminDb();
    const now = new Date().toISOString();
    await consumeMutationRateLimit(db, editor.uid, now);

    const deletedDates: string[] = [];
    await db.runTransaction(async (transaction) => {
      const refs = ids.map((id) => db.collection("houseCoachShifts").doc(id));
      const snaps = await transaction.getAll(...refs);
      if (snaps.some((snap) => !snap.exists)) throw new Error("house-coach-shift-not-found");
      deletedDates.splice(0, deletedDates.length, ...snaps.map((snap) => mapShiftDoc(snap).date));

      // POST와 같은 date-* 락을 잡는다. DELETE만 락이 없으면 삭제 중인 근무를
      // /api/schedules POST가 그대로 읽어 정상 저장을 겹침으로 거부할 수 있다.
      const lockIds = new Set<string>();
      snaps.forEach((snap) => {
        occupiedDates(mapShiftDoc(snap)).forEach((date) => lockIds.add(`date-${date}`));
      });
      const lockRefs = [...lockIds].map((id) => db.collection("scheduleMutationLocks").doc(id));
      if (lockRefs.length) await transaction.getAll(...lockRefs);

      snaps.forEach((snap, index) => {
        const shift = mapShiftDoc(snap);
        transaction.delete(refs[index]);
        transaction.set(db.collection("auditLogs").doc(), buildHouseCoachShiftAuditLog({
          action: "houseCoachShift.delete",
          actor: { ...editor, role: "admin" },
          shift,
          timestamp: now,
        }));
      });
      lockRefs.forEach((ref) => transaction.delete(ref));
      queueReportSourceBumps(transaction, db, "houseCoachShifts", monthKeysFromDates(deletedDates), now);
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
