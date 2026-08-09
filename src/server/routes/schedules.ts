import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { FieldValue, type DocumentData, type DocumentReference, type Transaction } from "@/server/firebase/firestore";
import { getAdminDb, requireScheduleEditor } from "@/server/firebase/admin";
import { buildScheduleAuditLog } from "@/domain/audit/auditLog";
import { monthKeysFromDates, queueReportSourceBumps } from "@/server/cache/reportCache";
import { consumeMutationRateLimit } from "@/server/security/rateLimit";
import { checkClientOverlap, checkWorkerOverlap, type TimeSlot } from "@/domain/schedule/overlap";
import { hasRole } from "@/domain/access/roles";
import { shiftDate, occupiedDates } from "@/domain/shared/dateHelpers";
import { typeAUnitGroupKeys, diffTypeASiblingBonusHours } from "@/domain/schedule/typeABonusAllocation";
import { validateScheduleInput } from "@/domain/schedule/scheduleValidation";
import { dayTypeOf } from "@/domain/coach/houseCoachValidation";
import type { HouseCoachDayType } from "@/types";
import { VACANT_WORKER_NAME, isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import { chunkForInQuery } from "@/domain/shared/inQueryChunk";
import {
  allocateTypeADayBonusMinutes,
  calcWork,
  getDailyLimitHours,
  isDailyLimitHard,
  isTypeABonusService,
} from "@/domain/schedule/workCalculation";
import {
  calcCareCoachUsedHoursForYear,
  assertScheduleBatchDateSpan,
  assertScheduleBatchSize,
  assertScheduleTransactionWrites,
  getScheduleMutationErrorStatus,
  isSchedulableClient,
  isValidFirestoreDocumentId,
  resolveCareCoachAnnualLimit,
  scheduleAttributedYears,
} from "@/domain/schedule/scheduleMutation";
import type { Client, Schedule, ScheduleWriteInput } from "@/types";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";

export const runtime = "nodejs";

// 클라이언트 서비스(saveSchedulesBatch)와 공유하는 쓰기 계약 (types/index.ts)
type ScheduleInput = ScheduleWriteInput;

function mapScheduleDoc(doc: { id: string; data(): DocumentData | undefined }): Schedule {
  return { id: doc.id, ...doc.data() } as Schedule;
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
    const body = await readJsonBody(request);
    const values = Array.isArray(body.items) ? body.items : [];
    assertScheduleBatchSize(values.length);
    const items: ScheduleInput[] = values.map((value: unknown) => validateScheduleInput(value));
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
          scheduleAttributedYears(item).forEach((year) => lockIds.add(`annual-${year}-${item.clientId}`));
        }
      });
      existingById.forEach((item) => {
        occupiedDates(item).forEach((date) => lockIds.add(`date-${date}`));
        if (item.service === "돌봄코치") {
          scheduleAttributedYears(item).forEach((year) => lockIds.add(`annual-${year}-${item.clientId}`));
        }
      });
      const lockRefs = [...lockIds].map((id) => db.collection("scheduleMutationLocks").doc(id));
      if (lockRefs.length) await transaction.getAll(...lockRefs);

      // ±2일. ±1은 겹침 검사에는 충분하지만 가산 캡 그룹에는 모자란다:
      // 자정 분할(splitBonusAtMidnight) 근무는 시작일과 익일 두 그룹에 걸치므로,
      // D±1에서 시작한 형제가 만드는 그룹(D−1 … D+2)까지 구성원이 빠짐없이 읽혀야
      // 재배분이 불완전한 집합으로 계산되지 않는다.
      const minDate = [...items, ...existingById.values()]
        .map((item) => shiftDate(item.date, -2))
        .sort()[0];
      const maxDate = [...items, ...existingById.values()]
        .map((item) => shiftDate(item.date, 2))
        .sort()
        .at(-1)!;
      // 충돌검사·한도·가산 재배분은 모두 "같은 근무자" 또는 "같은 대상자" 안에서만 성립한다.
      // 조직 전체 기간을 읽던 것을 이번 변경에 관련된 근무자·대상자 축으로 좁힌다
      // (검증 결과는 동일하고 읽기량만 줄어든다 — 대형 배치에서 수천 건 → 수십 건).
      const scopeSources = [...items, ...existingById.values()];
      const scopeWorkerIds = [...new Set(
        scopeSources.map((item) => item.workerId).filter((id): id is string => !!id && !isVacantWorkerId(id)),
      )];
      const scopeClientIds = [...new Set(scopeSources.map((item) => item.clientId).filter(Boolean))];

      const conflictDocs = new Map<string, Schedule>();
      for (const chunk of chunkForInQuery(scopeWorkerIds)) {
        const snap = await transaction.get(
          db.collection("schedules")
            .where("workerId", "in", chunk)
            .where("date", ">=", minDate).where("date", "<=", maxDate),
        );
        snap.docs.forEach((doc) => conflictDocs.set(doc.id, mapScheduleDoc(doc)));
      }
      for (const chunk of chunkForInQuery(scopeClientIds)) {
        const snap = await transaction.get(
          db.collection("schedules")
            .where("clientId", "in", chunk)
            .where("date", ">=", minDate).where("date", "<=", maxDate),
        );
        snap.docs.forEach((doc) => conflictDocs.set(doc.id, mapScheduleDoc(doc)));
      }
      let plannedSchedules = [...conflictDocs.values()];

      // 겸직(주거코치 + 지원인력) 이중배정 방지: 같은 사람(workerId == coachId)의
      // 주거코치 근무와 시간이 겹치는지 교차 검사한다.
      // 관련 근무자(coachId)로 좁혀 읽는다 — 다른 코치의 근무는 검사 대상이 아니다.
      const coachShiftDocs = new Map<string, DocumentData>();
      for (const chunk of chunkForInQuery(scopeWorkerIds)) {
        const snap = await transaction.get(
          db.collection("houseCoachShifts")
            .where("coachId", "in", chunk)
            .where("date", ">=", minDate).where("date", "<=", maxDate),
        );
        snap.docs.forEach((doc) => coachShiftDocs.set(doc.id, doc.data()));
      }
      // 주휴·연차·교육 마커는 시간 없는 하루 기록이라 startTime/endTime이 "00:00"으로 저장된다.
      // 이를 겹침 슬롯으로 만들면 그 날 자정을 지나는 근무가 "00:00~00:00과 겹침"으로 거부된다.
      // 실제 근무(work)만 검사한다 — /api/house-coach-shifts 쪽 겹침 검사와 같은 기준이다.
      const coachShiftSlots: TimeSlot[] = [...coachShiftDocs]
        .filter(([, data]) => dayTypeOf(data as { dayType?: HouseCoachDayType }) === "work")
        .map(([docId, data]) => {
        return {
          date: data.date,
          startTime: data.startTime,
          endTime: data.endTime,
          isOvernightEnd: data.isOvernightEnd ?? false,
          workerId: data.coachId,
          clientId: "house-coach",
          id: `coach:${docId}`,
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
        // 공백(미배정)은 근무자별 가산 캡 공유 대상이 아니다 — 단건 계산만 유지한다.
        if (isVacantWorkerId(schedule.workerId)) return;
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

      // 재배분 대상이 되는 형제는 전부 [minDate, maxDate] 안에서 시작하고, 자정을 넘기면
      // 그 다음날까지 걸친다. 따라서 공휴일은 이 구간 전체 + 하루를 읽어야 한다.
      // (이전에는 그룹 날짜와 D+1만 읽어, D−1에서 시작한 자정 분할 형제의 공휴일 여부를
      //  모른 채 재계산해 저장된 가산을 깎아 쓰는 버그가 있었다. DELETE 경로는 D−1까지
      //  읽고 있어 두 경로가 비대칭이었다.)
      const dates = new Set(items.flatMap((item) => occupiedDates(item)));
      for (let date = minDate; date <= maxDate; date = shiftDate(date, 1)) {
        dates.add(date);
        dates.add(shiftDate(date, 1));
      }
      const holidaySnaps = dates.size
        ? await transaction.getAll(...[...dates].map((date) => db.collection("holidays").doc(date)))
        : [];
      const holidaySet = new Set(holidaySnaps.filter((snap) => snap.exists).map((snap) => snap.id));
      const annualKeys = new Set(items
        .filter((item) => item.service === "돌봄코치")
        .flatMap((item) => scheduleAttributedYears(item).map((year) => `${year}:${item.clientId}`)));
      const annualSchedules = new Map<string, Schedule[]>();
      for (const key of annualKeys) {
        const [year, clientId] = key.split(":");
        const snap = await transaction.get(
          db.collection("schedules")
            .where("clientId", "==", clientId)
            .where("service", "==", "돌봄코치")
            // 전년도 12/31 야간 근무의 1/1 이후 구간도 해당 연도 한도에 포함한다.
            .where("date", ">=", `${Number(year) - 1}-12-31`)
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
        const isVacant = isVacantWorkerId(item.workerId);
        if (!isSchedulableClient(client)) throw new Error("inactive-client");
        // 공백(미배정) 근무는 실제 근무자가 없으므로 근무자 존재/역할/배정 검증을 건너뛴다.
        if (!isVacant) {
          if (!worker || !hasRole(worker, "worker") || !worker.isActive) throw new Error("invalid-assignment");
          if (!client.assignedStaffIds?.includes(item.workerId)) throw new Error("invalid-assignment");
        }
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
        // 공백(미배정)은 실제 근무자가 없어 근무자 겹침 대상이 아니다(공백끼리 겹쳐도 무방).
        if (
          (!isVacant && checkWorkerOverlap(slot, [...slots, ...coachShiftSlots]).hasOverlap) ||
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
        // 일일 한도는 근무자별 합산이므로 공백(미배정)은 건너뛴다.
        if (limitHours !== undefined && !isVacant) {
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
          const annualLimit = resolveCareCoachAnnualLimit(client);
          const candidate = {
            clientId: item.clientId,
            service: item.service,
            date: item.date,
            startTime: item.startTime,
            endTime: item.endTime,
            isOvernightEnd: item.isOvernightEnd ?? false,
            hours: result.effectiveHours,
          };
          for (const year of scheduleAttributedYears(candidate)) {
            const annualKey = `${year}:${item.clientId}`;
            const annual = calcCareCoachUsedHoursForYear(
              item.clientId,
              year,
              annualPlannedSchedules.get(annualKey) ?? [],
            );
            const added = calcCareCoachUsedHoursForYear(item.clientId, year, [candidate]);
            if (annual + added > annualLimit) throw new Error("annual-limit-exceeded");
          }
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
          workerName: isVacant ? VACANT_WORKER_NAME : worker!.name,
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
          for (const year of scheduleAttributedYears(plannedSchedule)) {
            annualPlannedSchedules.get(`${year}:${item.clientId}`)?.push(plannedSchedule);
          }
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
          // 공백은 그룹 배분에서 제외되므로 calcWork가 산출한 자체 가산을 그대로 둔다.
          if (isVacantWorkerId(pending.data.workerId)) continue;
          const bonusHours = (allocation.get(pending.ref.id) ?? 0) / 60;
          if (bonusHours > 0) pending.data.bonusHours = bonusHours;
          else delete pending.data.bonusHours;
        }
        siblingBonusUpdates = diffTypeASiblingBonusHours(members, allocation, pendingIds);
      }

      // 문서 쓰기 + 감사로그(각 2) + 형제 갱신·감사로그(각 2) + 락 삭제 + 캐시 버전 증가.
      // 상한을 넘으면 Firestore가 커밋 자체를 거부하므로 그 전에 사용자 오류로 돌려준다.
      assertScheduleTransactionWrites(
        pendingWrites.length * 2 + siblingBonusUpdates.length * 2 + lockRefs.length + affectedMonthDates.size,
      );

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
      // 형제 문서의 bonusHours가 바뀌면 그 문서가 속한 달의 보고서도 낡는다.
      // (예: 12/31 형제가 1/1 저장으로 재배분되면 전년도 이월·바우처 잔여가 그대로 캐시된다.)
      siblingBonusUpdates.forEach(({ schedule }) => affectedMonthDates.add(schedule.date));
      queueReportSourceBumps(transaction, db, "schedules", monthKeysFromDates(affectedMonthDates), now);
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error, getScheduleMutationErrorStatus);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const body = await readJsonBody(request);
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
          scheduleAttributedYears(schedule).forEach((year) => lockIds.add(`annual-${year}-${schedule.clientId}`));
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
          .filter((schedule) => isTypeABonusService(schedule.service) && !isVacantWorkerId(schedule.workerId))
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
      // 삭제로 한도가 풀려 형제의 bonusHours가 복원되면 그 형제의 달도 무효화해야 한다.
      siblingBonusUpdates.forEach(({ schedule }) => deletedDates.push(schedule.date));
      queueReportSourceBumps(transaction, db, "schedules", monthKeysFromDates(deletedDates), now);
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error, getScheduleMutationErrorStatus);
  }
}
