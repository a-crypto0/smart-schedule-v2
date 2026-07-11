import { NextRequest, NextResponse } from "next/server";
import { FieldValue, type DocumentData, type DocumentReference, type Transaction } from "firebase-admin/firestore";
import { getAdminDb, requireScheduleEditor } from "@/lib/firebase-admin";
import { SERVICES } from "@/constants";
import { buildScheduleAuditLog } from "@/domain/audit/auditLog";
import { bumpReportSources, monthKeysFromDates } from "@/lib/reportCache";
import { consumeMutationRateLimit } from "@/lib/mutationRateLimit";
import { checkClientOverlap, checkWorkerOverlap, type TimeSlot } from "@/domain/schedule/overlap";
import { hasRole } from "@/domain/access/roles";
import {
  allocateTypeADayBonusMinutes,
  calcWork,
  getDailyLimitHours,
  isDailyLimitHard,
  isTypeABonusService,
} from "@/domain/schedule/workCalculation";
import {
  calcCareCoachUsedHours,
  assertScheduleBatchDateSpan,
  assertScheduleBatchSize,
  getScheduleMutationErrorStatus,
  isSchedulableClient,
  isValidDateString,
  isValidFirestoreDocumentId,
  isValidTimeString,
  resolveCareCoachAnnualLimit,
} from "@/domain/schedule/scheduleMutation";
import type { Client, Schedule, ScheduleWriteInput } from "@/types";

export const runtime = "nodejs";

// 클라이언트 서비스(saveSchedulesBatch)와 공유하는 쓰기 계약 (types/index.ts)
type ScheduleInput = ScheduleWriteInput;

function shiftDate(date: string, amount: number): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + amount)).toISOString().slice(0, 10);
}

function occupiedDates(item: ScheduleInput): string[] {
  return item.isOvernightEnd ? [item.date, shiftDate(item.date, 1)] : [item.date];
}

function validateInput(value: unknown): ScheduleInput {
  const item = value as Partial<ScheduleInput>;
  if (
    !item ||
    typeof item.date !== "string" ||
    typeof item.clientId !== "string" ||
    typeof item.service !== "string" ||
    typeof item.workerId !== "string" ||
    typeof item.startTime !== "string" ||
    typeof item.endTime !== "string" ||
    typeof item.note !== "string" ||
    !SERVICES.includes(item.service as (typeof SERVICES)[number]) ||
    !isValidDateString(item.date) ||
    !isValidTimeString(item.startTime) ||
    !isValidTimeString(item.endTime) ||
    !isValidFirestoreDocumentId(item.clientId) ||
    !isValidFirestoreDocumentId(item.workerId) ||
    (item.id !== undefined && (typeof item.id !== "string" || !isValidFirestoreDocumentId(item.id))) ||
    (item.isOvernightEnd !== undefined && typeof item.isOvernightEnd !== "boolean")
  ) {
    throw new Error("invalid-schedule-input");
  }
  if (!item.isOvernightEnd && item.startTime >= item.endTime) throw new Error("invalid-time-range");
  return {
    ...(typeof item.id === "string" && { id: item.id }),
    date: item.date,
    clientId: item.clientId,
    service: item.service,
    workerId: item.workerId,
    startTime: item.startTime,
    endTime: item.endTime,
    note: item.note,
    ...(item.isOvernightEnd && { isOvernightEnd: true }),
  };
}

function mapScheduleDoc(doc: { id: string; data(): DocumentData | undefined }): Schedule {
  return { id: doc.id, ...doc.data() } as Schedule;
}

// 한 근무가 가산 캡을 공유하는 (근무자|날짜) 그룹 키 목록.
// 활동지원·자부담 가산 일 4h 캡은 같은 근무자 + 같은 날짜(근무 시작일)로 공유한다.
// 기본 근무는 시작일 그룹 하나. splitBonusAtMidnight 자정 넘김 근무는 시작일 세그먼트와
// 익일 세그먼트가 각 날짜 4h 캡을 따로 공유하므로 시작일+익일 두 그룹에 걸친다.
function typeAUnitGroupKeys(
  schedule: Pick<Schedule, "workerId" | "date" | "isOvernightEnd" | "splitBonusAtMidnight">,
): string[] {
  const keys = [`${schedule.workerId}|${schedule.date}`];
  if (schedule.splitBonusAtMidnight === true && schedule.isOvernightEnd === true) {
    keys.push(`${schedule.workerId}|${shiftDate(schedule.date, 1)}`);
  }
  return keys;
}

/** 재배분 결과 저장값과 달라진 기존 문서의 bonusHours 갱신 목록 (감사 로그용 원본 포함) */
function diffTypeASiblingBonusHours(
  members: Schedule[],
  allocation: Map<string, number>,
  skipIds: Set<string>,
): Array<{ schedule: Schedule; bonusHours: number }> {
  const updates: Array<{ schedule: Schedule; bonusHours: number }> = [];
  for (const member of members) {
    if (skipIds.has(member.id)) continue;
    const bonusHours = (allocation.get(member.id) ?? 0) / 60;
    if (Math.abs((member.bonusHours ?? 0) - bonusHours) > 1e-9) {
      updates.push({ schedule: member, bonusHours });
    }
  }
  return updates;
}

async function readReferencedDocs(
  transaction: Transaction,
  items: ScheduleInput[],
  existingById: Map<string, Schedule>,
) {
  const db = getAdminDb();
  const clientIds = new Set(items.map((item) => item.clientId));
  const workerIds = new Set(items.map((item) => item.workerId));
  existingById.forEach((item) => clientIds.add(item.clientId));
  const clientRefs = [...clientIds].map((id) => db.collection("clients").doc(id));
  const workerRefs = [...workerIds].map((id) => db.collection("users").doc(id));
  const clientSnaps = clientRefs.length ? await transaction.getAll(...clientRefs) : [];
  const workerSnaps = workerRefs.length ? await transaction.getAll(...workerRefs) : [];
  return {
    clients: new Map(clientSnaps.map((snap) => [snap.id, { id: snap.id, ...snap.data() } as Client])),
    workers: new Map(workerSnaps.map((snap) => [snap.id, snap.data()])),
  };
}

export async function POST(request: NextRequest) {
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const body = await request.json();
    const values = Array.isArray(body.items) ? body.items : [];
    assertScheduleBatchSize(values.length);
    const items: ScheduleInput[] = values.map((value: unknown) => validateInput(value));
    assertScheduleBatchDateSpan(items);
    const mutatingIds = new Set(items.flatMap((item) => item.id ? [item.id] : []));
    const db = getAdminDb();
    const now = new Date().toISOString();
    await consumeMutationRateLimit(db, editor.uid, now);

    // 캐시 무효화 대상 월 — 수정으로 날짜가 바뀌면 기존 날짜의 월도 포함해야 한다.
    const affectedMonthDates = new Set(items.map((item) => item.date));

    await db.runTransaction(async (transaction) => {
      const updateRefs = items
        .filter((item): item is ScheduleInput & { id: string } => Boolean(item.id))
        .map((item) => db.collection("schedules").doc(item.id));
      const updateSnaps = updateRefs.length ? await transaction.getAll(...updateRefs) : [];
      const existingById = new Map(updateSnaps.map((snap) => [snap.id, mapScheduleDoc(snap)]));
      if (updateSnaps.some((snap) => !snap.exists)) throw new Error("schedule-not-found");
      existingById.forEach((schedule) => affectedMonthDates.add(schedule.date));
      assertScheduleBatchDateSpan([...items, ...existingById.values()]);

      const { clients, workers } = await readReferencedDocs(transaction, items, existingById);
      const lockIds = new Set<string>();
      items.forEach((item) => {
        occupiedDates(item).forEach((date) => lockIds.add(`date-${date}`));
        if (item.service === "돌봄코치") {
          lockIds.add(`annual-${item.date.slice(0, 4)}-${item.clientId}`);
        }
      });
      existingById.forEach((item) => occupiedDates(item).forEach((date) => lockIds.add(`date-${date}`)));
      const lockRefs = [...lockIds].map((id) => db.collection("scheduleMutationLocks").doc(id));
      if (lockRefs.length) await transaction.getAll(...lockRefs);

      const minDate = [...items, ...existingById.values()]
        .map((item) => shiftDate(item.date, -1))
        .sort()[0];
      const maxDate = [...items, ...existingById.values()]
        .map((item) => shiftDate(item.date, 1))
        .sort()
        .at(-1)!;
      const conflictSnap = await transaction.get(
        db.collection("schedules").where("date", ">=", minDate).where("date", "<=", maxDate),
      );
      let plannedSchedules = conflictSnap.docs.map(mapScheduleDoc);

      // 겸직(주거코치 + 지원인력) 이중배정 방지: 같은 사람(workerId == coachId)의
      // 주거코치 근무와 시간이 겹치는지 교차 검사한다.
      const coachShiftSnap = await transaction.get(
        db.collection("houseCoachShifts").where("date", ">=", minDate).where("date", "<=", maxDate),
      );
      const coachShiftSlots: TimeSlot[] = coachShiftSnap.docs.map((doc) => {
        const data = doc.data();
        return {
          date: data.date,
          startTime: data.startTime,
          endTime: data.endTime,
          isOvernightEnd: data.isOvernightEnd ?? false,
          workerId: data.coachId,
          clientId: "house-coach",
          id: `coach:${doc.id}`,
        };
      });

      // 활동지원·자부담 가산 재배분 대상 그룹(같은 근무자·같은 시작일).
      // 수정으로 근무자/날짜/서비스가 바뀌는 경우 기존 문서 쪽 그룹도 재배분해야 한다.
      // splitBonusAtMidnight 자정 넘김 근무는 익일 그룹까지 대상에 포함한다.
      const typeAGroupKeys = new Set<string>();
      const typeAGroupDates = new Set<string>();
      const collectTypeAGroup = (
        schedule: Pick<Schedule, "workerId" | "date" | "service" | "isOvernightEnd">,
        split: boolean,
      ) => {
        if (!isTypeABonusService(schedule.service)) return;
        typeAUnitGroupKeys({ ...schedule, splitBonusAtMidnight: split }).forEach((key) => {
          typeAGroupKeys.add(key);
          typeAGroupDates.add(key.split("|")[1]);
        });
      };
      items.forEach((item) => collectTypeAGroup(
        { workerId: item.workerId, date: item.date, service: item.service, isOvernightEnd: item.isOvernightEnd },
        clients.get(item.clientId)?.splitBonusAtMidnight === true,
      ));
      existingById.forEach((existing) => collectTypeAGroup(existing, existing.splitBonusAtMidnight === true));

      const dates = new Set(items.flatMap((item) => occupiedDates(item)));
      // 그룹의 형제 근무가 자정을 넘길 수 있으므로 그룹 날짜와 그 다음날 공휴일까지 읽는다.
      typeAGroupDates.forEach((date) => {
        dates.add(date);
        dates.add(shiftDate(date, 1));
      });
      const holidaySnaps = dates.size
        ? await transaction.getAll(...[...dates].map((date) => db.collection("holidays").doc(date)))
        : [];
      const holidaySet = new Set(holidaySnaps.filter((snap) => snap.exists).map((snap) => snap.id));
      const annualKeys = new Set(items
        .filter((item) => item.service === "돌봄코치")
        .map((item) => `${item.date.slice(0, 4)}:${item.clientId}`));
      const annualSchedules = new Map<string, Schedule[]>();
      for (const key of annualKeys) {
        const [year, clientId] = key.split(":");
        const snap = await transaction.get(
          db.collection("schedules")
            .where("clientId", "==", clientId)
            .where("service", "==", "돌봄코치")
            .where("date", ">=", `${year}-01-01`)
            .where("date", "<=", `${year}-12-31`),
        );
        annualSchedules.set(key, snap.docs.map(mapScheduleDoc));
      }
      const annualPlannedSchedules = new Map(
        [...annualSchedules].map(([key, schedules]) => [
          key,
          schedules.filter((schedule) => !mutatingIds.has(schedule.id)),
        ]),
      );

      // 문서 쓰기는 가산 재배분 이후로 미룬다 (트랜잭션 읽기 → 쓰기 순서 유지 겸
      // 같은 문서를 두 번 쓰지 않기 위함).
      const pendingWrites: Array<{
        ref: DocumentReference;
        data: Omit<Schedule, "id">;
        action: "schedule.create" | "schedule.update";
      }> = [];

      for (const item of items) {
        const existing = item.id ? existingById.get(item.id) : undefined;
        const client = clients.get(item.clientId);
        const worker = workers.get(item.workerId);
        if (!isSchedulableClient(client)) throw new Error("inactive-client");
        if (!worker || !hasRole(worker, "worker") || !worker.isActive) throw new Error("invalid-assignment");
        if (!client.assignedStaffIds?.includes(item.workerId)) throw new Error("invalid-assignment");
        if (editor.role === "staff") {
          if (!client.assignedStaffIds?.includes(editor.uid)) throw new Error("unassigned-client");
          if (existing && !clients.get(existing.clientId)?.assignedStaffIds?.includes(editor.uid)) {
            throw new Error("unassigned-client");
          }
        }

        plannedSchedules = plannedSchedules.filter((schedule) => schedule.id !== item.id);
        const slot = {
          date: item.date,
          startTime: item.startTime,
          endTime: item.endTime,
          isOvernightEnd: item.isOvernightEnd ?? false,
          workerId: item.workerId,
          clientId: item.clientId,
          service: item.service,
          id: item.id,
        };
        const slots = plannedSchedules.map((schedule) => ({
          date: schedule.date,
          startTime: schedule.startTime,
          endTime: schedule.endTime,
          isOvernightEnd: schedule.isOvernightEnd ?? false,
          workerId: schedule.workerId,
          clientId: schedule.clientId,
          service: schedule.service,
          id: schedule.id,
        }));
        // 지원인력 시간 겹침은 다른 근무 + 본인의 주거코치 근무까지 함께 검사한다.
        if (
          checkWorkerOverlap(slot, [...slots, ...coachShiftSlots]).hasOverlap ||
          checkClientOverlap(slot, slots).hasOverlap
        ) {
          throw new Error("schedule-overlap");
        }

        const splitBonusAtMidnight = client.splitBonusAtMidnight === true;
        const result = calcWork({
          date: item.date,
          startTime: item.startTime,
          endTime: item.endTime,
          service: item.service,
          isOvernightEnd: item.isOvernightEnd ?? false,
          splitBonusAtMidnight,
        }, holidaySet);
        let hasWarning = false;
        const limitHours = getDailyLimitHours(item.service);
        if (limitHours !== undefined) {
          const sameServiceHours = plannedSchedules
            .filter((schedule) =>
              schedule.date === item.date &&
              schedule.workerId === item.workerId &&
              schedule.service === item.service
            )
            .reduce((sum, schedule) => sum + (schedule.hours ?? 0), 0);
          if (sameServiceHours + result.effectiveHours > limitHours) {
            if (isDailyLimitHard(item.service)) throw new Error("daily-limit-exceeded");
            hasWarning = true;
          }
        }
        if (item.service === "돌봄코치") {
          const year = item.date.slice(0, 4);
          const annualKey = `${year}:${item.clientId}`;
          const annualLimit = resolveCareCoachAnnualLimit(client);
          const annual = calcCareCoachUsedHours(item.clientId, annualPlannedSchedules.get(annualKey) ?? []);
          if (annual + result.effectiveHours > annualLimit) throw new Error("annual-limit-exceeded");
        }

        const ref: DocumentReference = item.id
          ? db.collection("schedules").doc(item.id)
          : db.collection("schedules").doc();
        const data: Omit<Schedule, "id"> = {
          date: item.date,
          clientId: item.clientId,
          clientName: client.name,
          service: item.service,
          workerId: item.workerId,
          workerName: worker.name,
          startTime: item.startTime,
          endTime: item.endTime,
          hours: result.effectiveHours,
          ...(result.bonusHours > 0 && { bonusHours: result.bonusHours }),
          ...(item.isOvernightEnd && { isOvernightEnd: true }),
          // 대상자 설정을 문서에 denormalize — 형제 재배분·명세서·삭제 복원이 클라이언트
          // 문서 없이도 자정 분할 여부를 알 수 있게 한다(clientName/bonusHours와 동일 패턴).
          ...(splitBonusAtMidnight && { splitBonusAtMidnight: true }),
          ...(hasWarning && { hasWarning: true }),
          note: item.note,
          createdBy: existing?.createdBy ?? editor.uid,
          updatedBy: editor.uid,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        };
        pendingWrites.push({ ref, data, action: existing ? "schedule.update" : "schedule.create" });
        const plannedSchedule = { id: ref.id, ...data };
        plannedSchedules.push(plannedSchedule);
        if (item.service === "돌봄코치") {
          annualPlannedSchedules.get(`${item.date.slice(0, 4)}:${item.clientId}`)?.push(plannedSchedule);
        }
      }

      // 활동지원·자부담 가산 일 4h 캡을 같은 근무자·같은 날짜 단위로 공유 재배분한다.
      // 활동지원이 우선 인정되므로, 예를 들어 자부담이 먼저 저장돼 있어도 같은 근무자의
      // 활동지원을 추가하면 기존 자부담 문서의 bonusHours가 잔여 한도로 줄어든다(형제 갱신).
      let siblingBonusUpdates: Array<{ schedule: Schedule; bonusHours: number }> = [];
      if (typeAGroupKeys.size > 0) {
        const members = plannedSchedules.filter((schedule) =>
          isTypeABonusService(schedule.service) &&
          typeAUnitGroupKeys(schedule).some((key) => typeAGroupKeys.has(key)),
        );
        const allocation = allocateTypeADayBonusMinutes(members, holidaySet);
        const pendingIds = new Set(pendingWrites.map((pending) => pending.ref.id));
        for (const pending of pendingWrites) {
          if (!isTypeABonusService(pending.data.service)) continue;
          const bonusHours = (allocation.get(pending.ref.id) ?? 0) / 60;
          if (bonusHours > 0) pending.data.bonusHours = bonusHours;
          else delete pending.data.bonusHours;
        }
        siblingBonusUpdates = diffTypeASiblingBonusHours(members, allocation, pendingIds);
      }

      for (const pending of pendingWrites) {
        transaction.set(pending.ref, pending.data);
        transaction.set(db.collection("auditLogs").doc(), buildScheduleAuditLog({
          action: pending.action,
          actor: editor,
          schedule: { id: pending.ref.id, ...pending.data },
          timestamp: now,
        }));
      }
      // 형제 문서의 bonusHours 재배분도 감사 로그로 남긴다(급여·청구에 영향 있는 값 변경).
      for (const { schedule, bonusHours } of siblingBonusUpdates) {
        transaction.update(db.collection("schedules").doc(schedule.id), {
          bonusHours: bonusHours > 0 ? bonusHours : FieldValue.delete(),
          updatedAt: now,
          updatedBy: editor.uid,
        });
        const { bonusHours: _prev, ...rest } = schedule;
        void _prev;
        transaction.set(db.collection("auditLogs").doc(), buildScheduleAuditLog({
          action: "schedule.update",
          actor: editor,
          schedule: { ...rest, ...(bonusHours > 0 && { bonusHours }), updatedBy: editor.uid, updatedAt: now },
          timestamp: now,
        }));
      }

      // 락 문서는 직렬화(동시 변경 충돌 감지)를 위해 트랜잭션에서 읽고(getAll) 다시 쓴다.
      // 같은 ref를 읽은 다른 트랜잭션이 이 쓰기로 인해 재시도되므로 직렬화가 보장된다.
      // set(merge) 대신 delete를 사용해 동일한 직렬화 효과를 내면서 락 문서가
      // 무한히 누적되지 않도록 한다.
      lockRefs.forEach((ref) => transaction.delete(ref));
    });

    // 급여/자부담 캐시 무효화(best-effort) — 실패해도 이미 커밋된 변경에는 영향 없음.
    try {
      await bumpReportSources(db, "schedules", monthKeysFromDates(affectedMonthDates));
    } catch (bumpError) {
      console.error("reportSources bump (schedules POST) failed:", bumpError);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: getScheduleMutationErrorStatus(message) });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const body = await request.json();
    const rawIds: unknown[] = Array.isArray(body.ids) ? body.ids : [];
    const ids = rawIds.filter((id): id is string => typeof id === "string");
    if (ids.length !== rawIds.length || ids.some((id) => !isValidFirestoreDocumentId(id))) {
      throw new Error("invalid-schedule-batch-size");
    }
    assertScheduleBatchSize(ids.length);

    const db = getAdminDb();
    const now = new Date().toISOString();
    await consumeMutationRateLimit(db, editor.uid, now);

    const deletedDates: string[] = [];
    await db.runTransaction(async (transaction) => {
      const refs = ids.map((id) => db.collection("schedules").doc(id));
      const snaps = await transaction.getAll(...refs);
      if (snaps.some((snap) => !snap.exists)) throw new Error("schedule-not-found");
      const schedules = snaps.map(mapScheduleDoc);
      assertScheduleBatchDateSpan(schedules);
      deletedDates.splice(0, deletedDates.length, ...schedules.map((schedule) => schedule.date));

      const clientIds = new Set(schedules.map((schedule) => schedule.clientId));
      const clientSnaps = clientIds.size
        ? await transaction.getAll(...[...clientIds].map((id) => db.collection("clients").doc(id)))
        : [];
      const clients = new Map(clientSnaps
        .filter((snap) => snap.exists)
        .map((snap) => [snap.id, { id: snap.id, ...snap.data() } as Client]));

      const lockIds = new Set<string>();
      schedules.forEach((schedule) => {
        occupiedDates(schedule).forEach((date) => lockIds.add(`date-${date}`));
        if (schedule.service === "돌봄코치") {
          lockIds.add(`annual-${schedule.date.slice(0, 4)}-${schedule.clientId}`);
        }
      });
      const lockRefs = [...lockIds].map((id) => db.collection("scheduleMutationLocks").doc(id));
      if (lockRefs.length) await transaction.getAll(...lockRefs);

      // 활동지원·자부담 삭제 시 같은 근무자·같은 날짜의 남은 근무에 가산 일 4h 한도를
      // 재배분한다 (예: 활동지원 삭제로 자부담 가산이 잔여 한도만큼 되살아남).
      const deletedIds = new Set(ids);
      // 삭제된 활동지원·자부담 근무가 풀어준 가산 캡 그룹(splitBonusAtMidnight 자정 넘김은 익일까지).
      const typeAGroupKeys = new Set(
        schedules
          .filter((schedule) => isTypeABonusService(schedule.service))
          .flatMap(typeAUnitGroupKeys),
      );
      let siblingBonusUpdates: Array<{ schedule: Schedule; bonusHours: number }> = [];
      if (typeAGroupKeys.size > 0) {
        // 시작일 ±1일까지 읽어 자정 분할 형제(전날 시작 야간 / 익일 시작 근무)를 포함한다.
        const groupDates = [...new Set(
          schedules
            .filter((schedule) => isTypeABonusService(schedule.service))
            .flatMap((schedule) => [shiftDate(schedule.date, -1), schedule.date, shiftDate(schedule.date, 1)]),
        )].sort();
        const groupSnap = await transaction.get(
          db.collection("schedules")
            .where("date", ">=", groupDates[0])
            .where("date", "<=", groupDates.at(-1)!),
        );
        // 자정 넘김 세그먼트가 그룹 마지막 날의 익일까지 걸칠 수 있으므로 +1일 공휴일도 읽는다.
        const holidayDates = [...new Set(groupDates.flatMap((date) => [date, shiftDate(date, 1)]))];
        const holidaySnaps = await transaction.getAll(
          ...holidayDates.map((date) => db.collection("holidays").doc(date)),
        );
        const holidaySet = new Set(holidaySnaps.filter((snap) => snap.exists).map((snap) => snap.id));
        const members = groupSnap.docs.map(mapScheduleDoc).filter((schedule) =>
          !deletedIds.has(schedule.id) &&
          isTypeABonusService(schedule.service) &&
          typeAUnitGroupKeys(schedule).some((key) => typeAGroupKeys.has(key)),
        );
        siblingBonusUpdates = diffTypeASiblingBonusHours(
          members,
          allocateTypeADayBonusMinutes(members, holidaySet),
          new Set(),
        );
      }

      schedules.forEach((schedule, index) => {
        if (editor.role === "staff") {
          const client = clients.get(schedule.clientId);
          if (!client?.assignedStaffIds?.includes(editor.uid)) throw new Error("unassigned-client");
        }
        transaction.delete(refs[index]);
        transaction.set(db.collection("auditLogs").doc(), buildScheduleAuditLog({
          action: "schedule.delete",
          actor: editor,
          schedule,
          timestamp: now,
        }));
      });
      // 삭제로 풀린 한도가 남은 형제에 복원되며 bonusHours가 바뀌면 감사 로그로 남긴다.
      for (const { schedule, bonusHours } of siblingBonusUpdates) {
        transaction.update(db.collection("schedules").doc(schedule.id), {
          bonusHours: bonusHours > 0 ? bonusHours : FieldValue.delete(),
          updatedAt: now,
          updatedBy: editor.uid,
        });
        const { bonusHours: _prev, ...rest } = schedule;
        void _prev;
        transaction.set(db.collection("auditLogs").doc(), buildScheduleAuditLog({
          action: "schedule.update",
          actor: editor,
          schedule: { ...rest, ...(bonusHours > 0 && { bonusHours }), updatedBy: editor.uid, updatedAt: now },
          timestamp: now,
        }));
      }
      lockRefs.forEach((ref) => transaction.delete(ref));
    });

    try {
      await bumpReportSources(db, "schedules", monthKeysFromDates(deletedDates));
    } catch (bumpError) {
      console.error("reportSources bump (schedules DELETE) failed:", bumpError);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: getScheduleMutationErrorStatus(message) });
  }
}
