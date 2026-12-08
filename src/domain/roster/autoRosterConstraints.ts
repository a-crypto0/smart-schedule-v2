// src/domain/roster/autoRosterConstraints.ts
// 후보 근무 1건이 놓일 수 있는지 판정하는 검사들.
//
// ⚠️ 여기서 쓰는 함수는 **근무 저장 경로가 쓰는 것과 같아야 한다**. 자동 배치가 자기만의
// 판정을 들고 있으면 "제안은 됐는데 저장은 거부되는" 상태가 생기고, 그때 사회복지사는
// 무엇이 맞는지 알 수 없다. 그래서 겹침은 overlap.ts, 시간은 workCalculation.ts, 일일 한도는
// dailyLimit.ts(`findDailyLimitExcess`), 돌봄코치 연간 한도는 careCoachLimit.ts(`findCareCoachAnnualOverflow`),
// 배정은 voucherUsage.ts를 그대로 쓴다 — 서버 저장 판정(`checkScheduleWrite`)이 쓰는 부품과 같다.
// 판정 함수를 통째로 부르지 않는 까닭: 인력 축 근무에는 대상자 id가 없고(by-workers가 뺀다), 가용성·주 52시간 같은
// 자동 배치만의 검사가 그 사이에 들어가며, 걸린 순서가 곧 화면의 건너뛴 이유다.
//
// 검사를 더할 때(매칭 제약 — 성별·자격, 이동 시간 같은 축)는 `checkCandidate`에 ①~⑦처럼 차례로 넣는다.
// 처음 걸린 검사가 건너뛴 이유(`SkipReason`)가 되므로 순서가 곧 보고 우선순위다.

import { checkClientOverlap, checkWorkerOverlap, toTimeSlot, type TimeSlot } from "@/domain/schedule/overlap";
import { calcWork, type WorkCalcResult } from "@/domain/schedule/workCalculation";
import { findDailyLimitExcess, type DailyLimitPeer } from "@/domain/schedule/dailyLimit";
import { softDailyLimitHitOf, type SoftDailyLimitHit } from "@/domain/schedule/dailyLimitWarning";
import { isClientAvailable, isWorkerAvailable } from "@/domain/availability/availability";
import { weekKey } from "@/domain/shared/dateHelpers";
import type { SkipReason } from "@/domain/roster/autoRosterTypes";
import type { Client, MonthAvailability, Schedule, WeeklyWindows, WorkerAxisShift } from "@/types";
import { careCoachAnnualLimitOf, findCareCoachAnnualOverflow } from "@/domain/schedule/careCoachLimit";
import { hasAnnualLimit } from "@/domain/service/serviceRegistry";

/** 판정 대상 후보 — 아직 문서가 아닌 "놓아 볼 자리". */
export interface Candidate {
  date: string;
  clientId: string;
  workerId: string;
  service: string;
  startTime: string;
  endTime: string;
  isOvernightEnd: boolean;
}

/** 판정에 필요한, 후보마다 바뀌지 않는 것들. */
export interface ConstraintContext {
  /** 대상자 축 근무(이미 있는 것 + 이 배치에서 앞서 놓은 것) */
  planned: Schedule[];
  /** 인력 축 근무 — 담당 밖 대상자의 것도 포함. 겹침·주간 합계의 진짜 기준이다. */
  workerAxis: WorkerAxisShift[];
  clientsById: Map<string, Client>;
  holidaySet: Set<string>;
  monthAvailability: MonthAvailability | undefined;
  weeklyByWorker: Record<string, WeeklyWindows>;
  /** 돌봄코치 연간 한도 검증용 그 해 근무. */
  careCoachAnnual: Schedule[];
  weeklyLimitMinutes: number;
}

/**
 * 인력 축 근무를 겹침 슬롯으로. 대상자를 모르므로 **문서마다 다른 가짜 clientId**를 준다.
 * 이래야 기관 서비스(주간활동·데이케어)의 "같은 서비스 + 다른 대상자는 충돌 아님" 규칙이
 * 그대로 성립한다 — 같은 값을 주면 남의 기관 근무가 전부 충돌로 잡힌다.
 */
function workerAxisToSlot(shift: WorkerAxisShift): TimeSlot {
  return {
    date: shift.date,
    startTime: shift.startTime,
    endTime: shift.endTime,
    isOvernightEnd: shift.isOvernightEnd ?? false,
    workerId: shift.workerId,
    clientId: `axis-${shift.id}`,
    service: shift.service,
    id: shift.id,
  };
}

/**
 * 일일 한도 합산에 넣을 그날 근무 — 대상자 축(`planned`) + 인력 축(`workerAxis` — 담당 밖 대상자의 근무까지).
 * 서버는 같은 근무자·같은 대상자 축을 읽어 같은 함수로 판정하므로, 대상자 축만 보면 같은 사람이 다른 대상자에게 한
 * 시니어·활동지원 시간을 빠뜨려 제안이 저장 때 `daily-limit-exceeded`로 배치째 거부됐다(A2-005).
 * - 같은 문서가 두 축에 다 있으면(선택 대상자의 근무·이 배치에서 놓은 근무) **대상자 축 것 하나만** 센다.
 * - 인력 축 근무는 대상자를 모르므로 문서마다 다른 가짜 대상자(`workerAxisToSlot`과 같다)를 준다 — 방문형(근무자 축)
 *   합산에는 들어가고, 기관형(대상자 축) 합산에는 들어가지 않는다(지금처럼 `planned`만).
 */
function dailyLimitPeers(candidate: Candidate, context: ConstraintContext): DailyLimitPeer[] {
  const plannedIds = new Set(context.planned.map((schedule) => schedule.id));
  return [
    ...context.planned.filter((schedule) => schedule.date === candidate.date),
    ...context.workerAxis
      .filter((shift) => shift.date === candidate.date && shift.workerId === candidate.workerId && !plannedIds.has(shift.id))
      .map((shift) => ({
        id: shift.id,
        date: shift.date,
        service: shift.service,
        workerId: shift.workerId,
        clientId: `axis-${shift.id}`,
        hours: shift.hours,
      })),
  ];
}

function candidateSlot(candidate: Candidate): TimeSlot {
  return {
    date: candidate.date,
    startTime: candidate.startTime,
    endTime: candidate.endTime,
    isOvernightEnd: candidate.isOvernightEnd,
    workerId: candidate.workerId,
    clientId: candidate.clientId,
    service: candidate.service,
  };
}

/**
 * 인력별·주별 실근무 분. 근무자 실적은 **시작일 기준**으로 귀속한다
 * (CLAUDE.md: 건수·급여·근무자 실적은 시작일 달에 귀속).
 * 인력 축 데이터가 없는 인력은 0으로 나온다 — 호출부가 필요한 인력을 모두 실어야 한다.
 */
export function buildWorkerWeeklyMinutes(shifts: WorkerAxisShift[]): Map<string, number> {
  const load = new Map<string, number>();
  for (const shift of shifts) {
    const minutes = Math.round((shift.hours ?? 0) * 60);
    if (minutes <= 0) continue;
    const key = `${shift.workerId}|${weekKey(shift.date)}`;
    load.set(key, (load.get(key) ?? 0) + minutes);
  }
  return load;
}

interface CheckResult {
  ok: boolean;
  reason?: SkipReason;
  /** 통과했을 때의 계산 결과 — 호출부가 다시 계산하지 않도록 함께 돌려준다. */
  calc?: WorkCalcResult;
  /**
   * 소프트 일일 한도(활동지원 12h·방문형 8h) 초과 — **막지 않는다.**
   * 통과한 후보에만 실린다. 계획이 확정된 뒤에만 세야 뒤에서 걸러진 후보의 경고가
   * 화면에 남지 않는다.
   */
  softLimitHit?: SoftDailyLimitHit;
}

/**
 * 후보 하나를 모든 축에서 검사한다. 배정(바우처)은 여기서 보지 않는다 —
 * 대상자별 예산 누계를 들고 있어야 해서 계획 루프(autoRosterPlan)가 판정한다.
 */
export function checkCandidate(
  candidate: Candidate,
  context: ConstraintContext,
  weeklyMinutes: Map<string, number>,
): CheckResult {
  const slot = candidateSlot(candidate);

  // ① 인력 겹침 — 인력 축이 진짜 기준이다. 대상자 축만 보면 담당 밖 근무를 놓친다.
  const workerSlots = context.workerAxis
    .filter((shift) => shift.workerId === candidate.workerId)
    .map(workerAxisToSlot);
  // 이 배치에서 앞서 놓은 근무도 함께 본다(아직 저장 전이라 인력 축 응답에 없다).
  const plannedWorkerSlots = context.planned
    .filter((schedule) => schedule.workerId === candidate.workerId)
    .map(toTimeSlot);
  if (checkWorkerOverlap(slot, dedupeById([...workerSlots, ...plannedWorkerSlots])).hasOverlap) {
    return { ok: false, reason: "overlap-worker" };
  }

  // ② 대상자 겹침
  const clientSlots = context.planned
    .filter((schedule) => schedule.clientId === candidate.clientId)
    .map(toTimeSlot);
  if (checkClientOverlap(slot, clientSlots).hasOverlap) {
    return { ok: false, reason: "overlap-client" };
  }

  // ③ 인력 가용성
  const workerCheck = isWorkerAvailable(
    candidate.workerId, candidate.date, candidate.startTime, candidate.endTime,
    candidate.isOvernightEnd, context.monthAvailability, context.weeklyByWorker[candidate.workerId],
  );
  if (!workerCheck.ok) return { ok: false, reason: "worker-unavailable" };

  // ④ 대상자 가용성
  const client = context.clientsById.get(candidate.clientId);
  if (client && !isClientAvailable(
    client, candidate.date, candidate.startTime, candidate.endTime, candidate.isOvernightEnd,
  )) {
    return { ok: false, reason: "client-unavailable" };
  }

  const calc = calcWork(
    {
      date: candidate.date,
      startTime: candidate.startTime,
      endTime: candidate.endTime,
      service: candidate.service,
      isOvernightEnd: candidate.isOvernightEnd,
    },
    context.holidaySet,
  );

  // ⑤ 일 한도(하드만) — 저장 판정과 같은 findDailyLimitExcess. 합산 축은 matchesDailyLimitScope가 정한다:
  //    방문형은 근무자(인력 축의 다른 대상자 근무까지 — dailyLimitPeers), 기관형은 대상자다. 기관형을 근무자로 세면
  //    동시 담당한 남의 이용시간까지 더해진다.
  const scope = {
    date: candidate.date,
    service: candidate.service,
    workerId: candidate.workerId,
    clientId: candidate.clientId,
  };
  const dailyExcess = findDailyLimitExcess(scope, calc.effectiveHours, dailyLimitPeers(candidate, context));
  if (dailyExcess?.hard) {
    return { ok: false, reason: "daily-limit" };
  }
  // 소프트 한도는 여기서 막지 않고 기록만 한다 — 사회복지사가 보고 판단할 값이다(같은 합계).
  const softLimitHit = softDailyLimitHitOf(scope, dailyExcess);

  // ⑥ 돌봄코치 연간 — 한도 미설정 대상자도 서버가 240h로 막으므로 배정과 별개로 검사한다.
  //    서버와 같은 판정이다: 연말 야간(12/31 → 1/1)은 해마다 그 해 귀속분만 더한다(B1-006).
  //    풀은 그 해 근무라 이듬해 몫은 풀에 든 연말 야간만 본다(이듬해 1/1 이후 근무는 서버가 본다).
  if (hasAnnualLimit(candidate.service)) {
    const overflow = findCareCoachAnnualOverflow(
      { ...scope, startTime: candidate.startTime, endTime: candidate.endTime, isOvernightEnd: candidate.isOvernightEnd, hours: calc.effectiveHours },
      context.careCoachAnnual,
      careCoachAnnualLimitOf(client),
    );
    if (overflow) {
      return { ok: false, reason: "annual-limit" };
    }
  }

  // ⑦ 주 52시간 — 법정 상한이라 넘기면 안 된다.
  const key = `${candidate.workerId}|${weekKey(candidate.date)}`;
  const weekMinutes = weeklyMinutes.get(key) ?? 0;
  if (weekMinutes + Math.round(calc.effectiveHours * 60) > context.weeklyLimitMinutes) {
    return { ok: false, reason: "weekly-52h" };
  }

  return { ok: true, calc, ...(softLimitHit && { softLimitHit }) };
}

/** 인력 축 응답과 화면이 든 근무가 겹칠 수 있다 — 같은 문서를 두 번 세면 주간 합계가 부푼다. */
function dedupeById(slots: TimeSlot[]): TimeSlot[] {
  const seen = new Set<string>();
  const result: TimeSlot[] = [];
  for (const slot of slots) {
    if (slot.id !== undefined) {
      if (seen.has(slot.id)) continue;
      seen.add(slot.id);
    }
    result.push(slot);
  }
  return result;
}
