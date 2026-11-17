import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { type DocumentReference, type Transaction } from "@/server/firebase/firestore";
import { getAdminDb, requireScheduleEditor } from "@/server/firebase/admin";
import { buildScheduleAuditLog } from "@/domain/audit/auditLog";
import {
  clientMonthSourceKeys,
  monthKeysFromDates,
  queueReportSourceBumps,
  workerMonthSourceKeys,
} from "@/server/cache/reportCache";
import { queueScheduleMonthGateBumps } from "@/server/cache/scheduleMonthGate";
import { queueScheduleVersionBumps } from "@/server/schedules/scheduleVersions";
import { consumeMutationRateLimit } from "@/server/security/rateLimit";
import { checkClientOverlap, checkWorkerOverlap } from "@/domain/schedule/overlap";
import { hasRole } from "@/domain/access/roles";
import { shiftDate, occupiedDates } from "@/domain/shared/dateHelpers";
import {
  collectTypeAGroupKeys,
  collectTypeAWorkerIds,
  diffTypeASiblingBonusHours,
  typeAReallocationSet,
  typeASiblingDates,
  TYPE_A_SIBLING_DATE_PADDING,
  allocateTypeADayBonusMinutes,
} from "@/domain/schedule/typeABonusAllocation";
import { chunkForInQuery } from "@/domain/shared/inQueryChunk";
import { validateScheduleInput } from "@/domain/schedule/scheduleValidation";
import { VACANT_WORKER_NAME, isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import {
  acquireMutationLocks,
  applySiblingBonusUpdates,
  collectScheduleLockIds,
  mapScheduleDoc,
  readCoachShiftSlots,
  readHolidaySet,
  readScopedSchedules,
  releaseMutationLocks,
} from "@/server/schedules/scheduleTransaction";
import { calcWork } from "@/domain/schedule/workCalculation";
import { matchesDailyLimitScope } from "@/domain/schedule/dailyLimit";
import { getDailyLimitHours, isDailyLimitHard, isTypeABonusService } from "@/domain/service/serviceRegistry";
import {
  assertScheduleBatchDateSpan,
  assertScheduleBatchSize,
  assertScheduleTransactionWrites,
  isSchedulableClient,
} from "@/server/schedules/scheduleRequestGuards";
import {
  careCoachAnnualOverflowInYear,
  resolveCareCoachAnnualLimit,
  scheduleAttributedYears,
} from "@/domain/schedule/careCoachLimit";
import { isValidFirestoreDocumentId } from "@/domain/shared/documentId";
import type { Client, Schedule, ScheduleWriteInput } from "@/types";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { getScheduleMutationErrorStatus } from "@/server/http/scheduleMutationErrorStatus";

// 클라이언트 서비스(saveSchedulesBatch)와 공유하는 쓰기 계약 (types/index.ts)
type ScheduleInput = ScheduleWriteInput;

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

    // 캐시 무효화 대상 월을 정할 **날짜** 집합 — 수정으로 날짜가 바뀌면 기존 날짜도 넣어야 한다.
    // 월로 접는 것은 응답 때다(`monthKeysFromDates`).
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
      // 수정으로 날짜가 바뀌면 기존 날짜도 잠가야 하므로 저장할 항목과 기존 문서를 함께 넣는다.
      const lockRefs = await acquireMutationLocks(
        transaction, db, collectScheduleLockIds([...items, ...existingById.values()]),
      );

      // ±2일. ±1은 겹침 검사에는 충분하지만 가산 캡 그룹에는 모자란다:
      // 자정 분할(splitBonusAtMidnight) 근무는 시작일과 익일 두 그룹에 걸치므로,
      // D±1에서 시작한 형제가 만드는 그룹(D−1 … D+2)까지 구성원이 빠짐없이 읽혀야
      // 재배분이 불완전한 집합으로 계산되지 않는다.
      const minDate = [...items, ...existingById.values()]
        .map((item) => shiftDate(item.date, -TYPE_A_SIBLING_DATE_PADDING))
        .sort()[0];
      const maxDate = [...items, ...existingById.values()]
        .map((item) => shiftDate(item.date, TYPE_A_SIBLING_DATE_PADDING))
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

      const scopedSchedules = await readScopedSchedules(transaction, db, {
        workerIds: scopeWorkerIds, clientIds: scopeClientIds, minDate, maxDate,
      });
      let plannedSchedules = [...scopedSchedules.values()];

      // 겸직(주거코치 + 지원인력) 이중배정 방지: 같은 사람(workerId == coachId)의
      // 주거코치 근무와 시간이 겹치는지 교차 검사한다.
      const coachShiftSlots = await readCoachShiftSlots(transaction, db, scopeWorkerIds, minDate, maxDate);

      // 활동지원·자부담 가산 재배분 대상 그룹(같은 근무자·같은 시작일).
      // 수정으로 근무자/날짜/서비스가 바뀌는 경우 기존 문서 쪽 그룹도 재배분해야 한다.
      // splitBonusAtMidnight 자정 넘김 근무는 익일 그룹까지 대상에 포함한다.
      const typeAGroupKeys = collectTypeAGroupKeys([
        ...items.map((item) => ({
          workerId: item.workerId,
          date: item.date,
          service: item.service,
          isOvernightEnd: item.isOvernightEnd,
          splitBonusAtMidnight: clients.get(item.clientId)?.splitBonusAtMidnight === true,
        })),
        ...existingById.values(),
      ]);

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
      const holidaySet = await readHolidaySet(transaction, db, dates);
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
          pairSupport: item.pairSupport === true,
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
          pairSupport: schedule.pairSupport === true,
        }));
        // 지원인력 시간 겹침은 다른 근무 + 본인의 주거코치 근무까지 함께 검사한다.
        // 공백(미배정)은 실제 근무자가 없어 근무자 겹침 대상이 아니다(공백끼리 겹쳐도 무방).
        if (!isVacant && checkWorkerOverlap(slot, [...slots, ...coachShiftSlots]).hasOverlap) {
          throw new Error("schedule-overlap");
        }
        // 대상자 축 — 2인 동시 지원은 짝 **둘 다** 표시돼 있어야 열린다. 항목은 순서대로 처리되므로
        // 근무 창은 짝 근무의 표시 추가를 먼저, 새 근무를 나중에 보낸다.
        const clientOverlap = checkClientOverlap(slot, slots);
        if (clientOverlap.hasOverlap) {
          throw new Error(clientOverlap.reason === "pair-support-full" ? "pair-support-capacity-exceeded" : "schedule-overlap");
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
        // (기관 서비스는 대상자별 합산이라 공백이어도 의미가 있지만, 공백 근무는 인력이
        //  정해지기 전 임시 칸이므로 기존대로 한도 검사를 건너뛴다.)
        if (limitHours !== undefined && !isVacant) {
          const sameServiceHours = plannedSchedules
            .filter((schedule) => matchesDailyLimitScope(item, schedule))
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
          // 해마다 그 해에 읽어 둔 풀로 판정한다(근무 창·끌기 복사·지난달 복사도 같은 식 — careCoachLimit).
          for (const year of scheduleAttributedYears(candidate)) {
            const pool = annualPlannedSchedules.get(`${year}:${item.clientId}`) ?? [];
            if (careCoachAnnualOverflowInYear(candidate, year, pool, annualLimit)) {
              throw new Error("annual-limit-exceeded");
            }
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
          ...(item.pairSupport && { pairSupport: true }),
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
        // 삭제 경로와 같은 규칙: 계산 입력은 읽어온 풀 전체, 기록 대상은 관여 그룹의 구성원.
        const { pool, members } = typeAReallocationSet(plannedSchedules, typeAGroupKeys);
        const allocation = allocateTypeADayBonusMinutes(pool, holidaySet);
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

      // 캐시 무효화 축 — 저장할 근무, 수정 전 문서(근무자·대상자·날짜가 바뀌었을 수 있다),
      // 가산 재배분으로 bonusHours가 바뀐 형제까지 전부 포함해야 그 사람 달력이 낡지 않는다.
      const bumpSources = [
        ...items,
        ...existingById.values(),
        ...siblingBonusUpdates.map(({ schedule }) => schedule),
      ];
      const workerSourceKeys = workerMonthSourceKeys(bumpSources);
      const clientSourceKeys = clientMonthSourceKeys(bumpSources);
      // 달력이 실시간으로 받을 "바뀌었다" 신호 — 대상자당 문서 1건(안에 월별 카운터).
      const signalClientIds = [...new Set(bumpSources.map((item) => item.clientId).filter(Boolean))];

      // 쓰기 수 = 문서 쓰기·감사로그(건당 2) + 형제 갱신·감사로그(건당 2) + 락 삭제
      // + 조직 월 게이트(`affectedMonthDates` — 날짜 수로 센다) + 근무자·대상자 월 게이트 + 달력 신호(대상자당 1).
      // ⚠️ 형제 날짜는 이 검사 뒤에 더해진다 — 다른 달의 형제(1/1 저장의 12/31 형제)는 조직 게이트 1건이 덜 세진다.
      // 480/500 여유가 덮지만 DELETE는 형제 월을 미리 센다(코드 정렬은 B3 1′ 후속).
      // 상한을 넘으면 Firestore가 커밋 자체를 거부하므로 그 전에 사용자 오류로 돌려준다.
      assertScheduleTransactionWrites(
        pendingWrites.length * 2 + siblingBonusUpdates.length * 2 + lockRefs.length
        + affectedMonthDates.size + workerSourceKeys.length
        + clientSourceKeys.length + signalClientIds.length,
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
      applySiblingBonusUpdates(transaction, db, siblingBonusUpdates, editor, now);

      releaseMutationLocks(transaction, lockRefs);
      // 형제 문서의 bonusHours가 바뀌면 그 문서가 속한 달의 보고서도 낡는다.
      // (예: 12/31 형제가 1/1 저장으로 재배분되면 전년도 이월·바우처 잔여가 그대로 캐시된다.)
      siblingBonusUpdates.forEach(({ schedule }) => affectedMonthDates.add(schedule.date));
      // 조직 월 게이트는 대상자 맵과 함께 올린다 — 현황 이월 캐시가 바뀐 대상자만 다시 계산한다.
      // 그 월 집합은 affectedMonthDates의 월과 같다(둘 다 저장 항목·수정 전 문서·형제의 날짜).
      queueScheduleMonthGateBumps(transaction, db, bumpSources, now);
      queueReportSourceBumps(transaction, db, "schedulesWorker", workerSourceKeys, now);
      queueReportSourceBumps(transaction, db, "schedulesClient", clientSourceKeys, now);
      queueScheduleVersionBumps(transaction, db, bumpSources, now);
    });

    // 클라이언트의 이월 세션 캐시를 **걸리는 달만** 지우게 한다. 이월은 전월까지만 쓰므로
    // 당월 저장은 응답을 바꾸지 않는데도 예전에는 매번 재요청이 나갔다.
    return NextResponse.json({ success: true, affectedMonths: monthKeysFromDates(affectedMonthDates) });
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

      const lockRefs = await acquireMutationLocks(transaction, db, collectScheduleLockIds(schedules));

      // 활동지원·자부담 삭제 시 같은 근무자·같은 날짜의 남은 근무에 가산 일 4h 한도를
      // 재배분한다 (예: 활동지원 삭제로 자부담 가산이 잔여 한도만큼 되살아남).
      const deletedIds = new Set(ids);
      // 삭제된 활동지원·자부담 근무가 풀어준 가산 캡 그룹(splitBonusAtMidnight 자정 넘김은 익일까지).
      const typeAGroupKeys = collectTypeAGroupKeys(schedules);
      let siblingBonusUpdates: Array<{ schedule: Schedule; bonusHours: number }> = [];
      if (typeAGroupKeys.size > 0) {
        // 시작일 ±2일까지 읽어 자정 분할 형제와 **그 형제가 속한 다음 그룹의 구성원**까지
        // 포함한다. 저장 경로와 같은 상수를 쓴다 — 예전에는 여기만 ±1이라, 삭제 재배분이
        // 불완전한 집합으로 계산한 부풀린 가산을 형제 문서에 그대로 저장했다.
        const groupDates = typeASiblingDates(
          schedules
            .filter((schedule) => isTypeABonusService(schedule.service))
            .map((schedule) => schedule.date),
        );
        // 가산 캡 그룹 키가 `근무자|날짜`라 형제는 반드시 이 근무자들 안에 있다 →
        // 날짜 범위만으로 조직 전체를 읽지 않고 근무자 축으로 좁힌다(POST 경로와 같은 원칙).
        const groupWorkerIds = collectTypeAWorkerIds(schedules);
        const groupDocs = new Map<string, Schedule>();
        for (const chunk of chunkForInQuery(groupWorkerIds)) {
          const chunkSnap = await transaction.get(
            db.collection("schedules")
              .where("workerId", "in", chunk)
              .where("date", ">=", groupDates[0])
              .where("date", "<=", groupDates.at(-1)!),
          );
          chunkSnap.docs.forEach((doc) => groupDocs.set(doc.id, mapScheduleDoc(doc)));
        }
        // 자정 넘김 세그먼트가 그룹 마지막 날의 익일까지 걸칠 수 있으므로 +1일 공휴일도 읽는다.
        const holidaySet = await readHolidaySet(
          transaction, db, groupDates.flatMap((date) => [date, shiftDate(date, 1)]),
        );
        // 계산에는 읽어온 풀 전체를, 기록은 관여 그룹의 구성원만 — 둘을 같은 집합으로
        // 두면 형제의 익일 그룹에서 다른 구성원이 빠져 캡을 독차지한 값이 저장된다.
        const { pool, members } = typeAReallocationSet(
          [...groupDocs.values()].filter((schedule) => !deletedIds.has(schedule.id)),
          typeAGroupKeys,
        );
        siblingBonusUpdates = diffTypeASiblingBonusHours(
          members,
          allocateTypeADayBonusMinutes(pool, holidaySet),
          new Set(),
        );
      }

      const bumpSources = [
        ...schedules,
        ...siblingBonusUpdates.map(({ schedule }) => schedule),
      ];
      const workerSourceKeys = workerMonthSourceKeys(bumpSources);
      const clientSourceKeys = clientMonthSourceKeys(bumpSources);
      const signalClientIds = [...new Set(bumpSources.map((item) => item.clientId).filter(Boolean))];
      // 쓰기 수 = 삭제·감사로그(건당 2) + 형제 갱신·감사로그(건당 2) + 락 삭제
      // + 조직 월 게이트(삭제·형제의 월) + 근무자·대상자 월 게이트 + 달력 신호(대상자당 1).
      // POST에만 있던 상한 검사를 DELETE에도 맞춘다 — 게이트·신호가 관여한 근무자·대상자 수만큼
      // 늘어 150건 배치가 상한(MAX_SCHEDULE_TRANSACTION_WRITES)에 닿을 수 있다.
      assertScheduleTransactionWrites(
        schedules.length * 2 + siblingBonusUpdates.length * 2 + lockRefs.length
        // 형제의 달도 커밋 직전에 deletedDates로 합쳐지므로 여기서 함께 센다(과소 계산 금지).
        + monthKeysFromDates([
          ...deletedDates,
          ...siblingBonusUpdates.map(({ schedule }) => schedule.date),
        ]).length
        + workerSourceKeys.length + clientSourceKeys.length + signalClientIds.length,
      );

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
      applySiblingBonusUpdates(transaction, db, siblingBonusUpdates, editor, now);
      releaseMutationLocks(transaction, lockRefs);
      // 삭제로 한도가 풀려 형제의 bonusHours가 복원되면 그 형제의 달도 무효화해야 한다.
      siblingBonusUpdates.forEach(({ schedule }) => deletedDates.push(schedule.date));
      queueScheduleMonthGateBumps(transaction, db, bumpSources, now);
      queueReportSourceBumps(transaction, db, "schedulesWorker", workerSourceKeys, now);
      queueReportSourceBumps(transaction, db, "schedulesClient", clientSourceKeys, now);
      queueScheduleVersionBumps(transaction, db, bumpSources, now);
    });

    return NextResponse.json({ success: true, affectedMonths: monthKeysFromDates(deletedDates) });
  } catch (error) {
    return apiErrorResponse(error, getScheduleMutationErrorStatus);
  }
}
