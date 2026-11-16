// src/domain/voucher/patternBudgetPlan.ts
// 패턴 적용을 "되는 날까지"로 자르는 계획 — 날짜 순으로 배정(예산)을 소진하다가
// 남은 배정에 들어가지 않는 날짜는 **그 날짜만 건너뛰고** 계속 간다.
//
// 왜 필요한가: 예전 패턴 적용은 두 극단만 있었다.
//   ① 월 배정(활동지원 시간·장기요양 금액·돌봄코치 월/연)은 **아무도 검사하지 않아** 초과 생성.
//   ② 시니어 일 3h·돌봄코치 연 240h는 걸리면 throw로 **배치 전체가 취소**.
// 그 사이가 없었다. 여기서는 둘 다 "그 날짜만 건너뛴다"로 통일한다.
//
// 예산 계산은 새로 만들지 않는다 — 현황 패널·바우처 제안과 같은 computeVouchers를 쓴다.
// 소비량도 같은 costInVoucher다. 규칙이 세 곳에서 갈리지 않게 하는 것이 요점이다.
//
// ⚠️ 이것은 **미리보기 추정치**다. 활동지원은 가산까지 배정을 소비하는데 가산은 서버가
//    근무자·하루 4시간 공유 캡으로 재배분하므로(allocateTypeADayBonusMinutes) 최종 저장값과
//    조금 어긋날 수 있다. 서버에는 여전히 월 배정 하드 가드가 없다.
import { checkClientOverlap, checkWorkerOverlap, toTimeSlot } from "@/domain/schedule/overlap";
import {
  calcWork,
  getDailyLimitHours,
  isDailyLimitHard,
  matchesDailyLimitScope,
} from "@/domain/schedule/workCalculation";
import {
  checkSoftDailyLimit,
  type SoftDailyLimitHit,
} from "@/domain/schedule/dailyLimitWarning";
import { buildMonthPrefix } from "@/domain/schedule/monthlyAttribution";
import { calcCareCoachUsedHoursForYear } from "@/domain/schedule/scheduleMutation";
import { getPatternDates, patternSlot, toPatternSchedule } from "@/domain/voucher/patternApply";
import {
  computeVouchers,
  costInVoucher,
  voucherKindOfService,
  type VoucherKind,
} from "@/domain/voucher/voucherUsage";
import type { Client, Pattern, Schedule, UnitPrice } from "@/types";
import { DEFAULT_CARE_COACH_ANNUAL_LIMIT_HOURS } from "@/domain/service/careCoachLimit";

/** 잔여 비교의 반올림 여유 — 0.1시간 단위 계산에서 부동소수 오차로 하루가 잘리는 것을 막는다. */
const ROUNDING_EPSILON = 0.01;

export interface PatternBudgetPlanInput {
  /** 적용할 패턴(사용자가 체크한 것만) */
  patterns: Pattern[];
  year: number;
  /** 1~12 */
  month: number;
  holidaySet: Set<string>;
  /** 이번 달 검증 조회 결과 — 겹침·일 한도·배정 사용량의 기준 */
  existingSchedules: Schedule[];
  clients: Client[];
  /** 연초~전월 근무(요약) — 이월·돌봄코치 연간 계산용 */
  historySchedules: Schedule[];
  /** 이번 달 공휴일 이름 — 서울시 명절 추가 시간 판정 */
  monthHolidayNames: string[];
  unitPrices: UnitPrice[];
  /**
   * 돌봄코치 연간 한도 검증용 그 해 근무.
   * 배정(computeVouchers)은 `돌봄코치AnnualLimit`이 설정된 대상자만 다루지만 서버는 미설정도
   * 240h로 막으므로(server resolveCareCoachAnnualLimit) 이 검사를 따로 유지한다.
   */
  careCoachAnnualSchedules?: Schedule[];
}

export interface PatternBudgetDatePlan {
  pattern: Pattern;
  /** 생성할 날짜 */
  okDates: string[];
  /** 이미 있는 근무와 시간이 겹쳐 건너뛴 날짜 */
  conflictDates: string[];
  /** 남은 배정(바우처)에 들어가지 않아 건너뛴 날짜 */
  budgetSkippedDates: string[];
  /** 시니어 일 3h·돌봄코치 연간 한도에 걸려 건너뛴 날짜 */
  limitSkippedDates: string[];
}

/** 생성할 근무 1건 — 날짜 순. 저장 메타(작성자·시각)는 호출부가 채운다. */
export interface PlannedPatternShift {
  pattern: Pattern;
  date: string;
  hours: number;
  bonusHours: number;
}

export interface PatternBudgetStatus {
  clientId: string;
  clientName: string;
  kind: VoucherKind;
  label: string;
  unit: "hours" | "won";
  remainingBefore: number;
  remainingAfter: number;
}

export interface PatternBudgetPlan {
  perPattern: PatternBudgetDatePlan[];
  shifts: PlannedPatternShift[];
  /** 예산을 실제로 쓴 바우처만 — 패널이 "적용 후 잔여"를 보여주는 데 쓴다 */
  budgets: PatternBudgetStatus[];
  /** 소프트 일일 한도(활동지원 12h·방문형 8h) 초과 — **막지 않고 알리기만** 한다. */
  softLimitHits: SoftDailyLimitHit[];
}

interface Candidate {
  pattern: Pattern;
  date: string;
}

interface BudgetEntry {
  clientId: string;
  clientName: string;
  kind: VoucherKind;
  label: string;
  unit: "hours" | "won";
  remainingBefore: number;
  remaining: number;
  touched: boolean;
}

const budgetKey = (clientId: string, kind: VoucherKind) => `${clientId}:${kind}`;

/**
 * 대상자별 바우처 잔여를 시드한다.
 * 한도가 설정된 바우처만 나오므로(computeVouchers), 설정이 없으면 예산 검사를 하지 않는다 —
 * "한도를 모른다"와 "한도가 0이다"는 다르다.
 */
function seedBudgets(input: PatternBudgetPlanInput, clientIds: Set<string>): Map<string, BudgetEntry> {
  const { clients, existingSchedules, historySchedules, year, month, monthHolidayNames, unitPrices, holidaySet } = input;
  const monthPrefix = buildMonthPrefix(year, month);
  const budgets = new Map<string, BudgetEntry>();

  for (const clientId of clientIds) {
    const client = clients.find((entry) => entry.id === clientId);
    if (!client) continue;
    const clientSchedules = existingSchedules.filter((s) => s.clientId === clientId);
    const vouchers = computeVouchers(
      client, clientSchedules, historySchedules, year, month, monthPrefix,
      monthHolidayNames, unitPrices, holidaySet,
    );
    for (const voucher of vouchers) {
      budgets.set(budgetKey(clientId, voucher.kind), {
        clientId,
        clientName: client.name,
        kind: voucher.kind,
        label: voucher.label,
        unit: voucher.unit,
        remainingBefore: voucher.remaining,
        remaining: voucher.remaining,
        touched: false,
      });
    }
  }
  return budgets;
}

/**
 * 패턴들을 그 달의 날짜로 펼쳐 **날짜 순**으로 하나씩 판정한다.
 *
 * 예전 루프는 패턴 우선(패턴1의 한 달 → 패턴2의 한 달) 순회라 "월말부터 부족해진다"는
 * 사용자 기대와 어긋났다. 날짜 순이어야 여러 패턴이 같은 배정을 앞 날짜부터 공평히 쓴다.
 */
export function buildPatternBudgetPlan(input: PatternBudgetPlanInput): PatternBudgetPlan {
  const { patterns, year, month, holidaySet, existingSchedules, clients, careCoachAnnualSchedules = [] } = input;

  const candidates: Candidate[] = patterns
    .flatMap((pattern) =>
      getPatternDates(pattern, year, month, holidaySet).map((date) => ({ pattern, date })),
    )
    .sort((a, b) =>
      a.date.localeCompare(b.date) ||
      a.pattern.startTime.localeCompare(b.pattern.startTime) ||
      a.pattern.id.localeCompare(b.pattern.id),
    );

  const plans = new Map<string, PatternBudgetDatePlan>(
    patterns.map((pattern) => [
      pattern.id,
      { pattern, okDates: [], conflictDates: [], budgetSkippedDates: [], limitSkippedDates: [] },
    ]),
  );
  const budgets = seedBudgets(input, new Set(patterns.map((pattern) => pattern.clientId)));

  const planned = [...existingSchedules];
  const annualPool = [...careCoachAnnualSchedules];
  const shifts: PlannedPatternShift[] = [];
  const softLimitHits: SoftDailyLimitHit[] = [];

  for (const { pattern, date } of candidates) {
    const plan = plans.get(pattern.id);
    if (!plan) continue;

    // ① 겹침 — 이미 있는 근무·같은 배치의 앞선 근무와 시간이 겹치면 건너뛴다.
    const slot = patternSlot(pattern, date);
    const slots = planned.map(toTimeSlot);
    if (checkWorkerOverlap(slot, slots).hasOverlap || checkClientOverlap(slot, slots).hasOverlap) {
      plan.conflictDates.push(date);
      continue;
    }

    const calc = calcWork(
      {
        date,
        startTime: pattern.startTime,
        endTime: pattern.endTime,
        service: pattern.service,
        isOvernightEnd: pattern.isOvernightEnd ?? false,
      },
      holidaySet,
    );

    // ② 시니어 일 3h — 서버가 하드로 막는 값이다. 예전에는 throw로 배치 전체를 취소했다.
    const dailyLimit = getDailyLimitHours(pattern.service);
    if (dailyLimit !== undefined && isDailyLimitHard(pattern.service)) {
      const scope = { date, service: pattern.service, workerId: pattern.workerId, clientId: pattern.clientId };
      const sameDayHours = planned
        .filter((schedule) => matchesDailyLimitScope(scope, schedule))
        .reduce((sum, schedule) => sum + (schedule.hours ?? 0), 0);
      if (sameDayHours + calc.effectiveHours > dailyLimit) {
        plan.limitSkippedDates.push(date);
        continue;
      }
    }

    // ③ 돌봄코치 연간 — 한도 미설정 대상자도 서버가 240h로 막으므로 배정과 별개로 검사한다.
    //    누계는 서버와 같은 함수로 센다(연말 야간 근무의 연 경계 분할 포함).
    if (pattern.service === "돌봄코치") {
      const client = clients.find((entry) => entry.id === pattern.clientId);
      const annualLimit = client?.돌봄코치AnnualLimit ?? DEFAULT_CARE_COACH_ANNUAL_LIMIT_HOURS;
      const usedHours = calcCareCoachUsedHoursForYear(pattern.clientId, String(year), annualPool);
      if (usedHours + calc.effectiveHours > annualLimit) {
        plan.limitSkippedDates.push(date);
        continue;
      }
    }

    // ④ 월 배정(바우처) — 남은 배정에 이 근무가 들어가지 않으면 그 날짜만 건너뛴다.
    const kind = voucherKindOfService(pattern.service);
    const budget = kind ? budgets.get(budgetKey(pattern.clientId, kind)) : undefined;
    let cost = 0;
    if (kind && budget) {
      const client = clients.find((entry) => entry.id === pattern.clientId);
      cost = client
        ? costInVoucher(kind, calc, pattern.service, client, input.unitPrices, date, holidaySet)
        : 0;
      // 단가표가 없으면 cost가 0으로 나온다 — "소비량을 모른다"는 뜻이라 막지 않는다.
      if (cost > 0 && cost > budget.remaining + ROUNDING_EPSILON) {
        plan.budgetSkippedDates.push(date);
        continue;
      }
    }

    // 적용은 하되 초과는 알린다 — 소프트 한도는 차단 조건이 아니다.
    const softHit = checkSoftDailyLimit(
      { date, service: pattern.service, workerId: pattern.workerId, clientId: pattern.clientId },
      calc.effectiveHours,
      planned,
    );
    if (softHit) softLimitHits.push(softHit);

    plan.okDates.push(date);
    shifts.push({ pattern, date, hours: calc.effectiveHours, bonusHours: calc.bonusHours });
    const plannedShift: Schedule = {
      ...toPatternSchedule(pattern, date),
      hours: calc.effectiveHours,
      ...(calc.bonusHours > 0 && { bonusHours: calc.bonusHours }),
    };
    planned.push(plannedShift);
    if (pattern.service === "돌봄코치") annualPool.push(plannedShift);
    if (budget && cost > 0) {
      budget.remaining = Math.round((budget.remaining - cost) * 100) / 100;
      budget.touched = true;
    }
  }

  return {
    perPattern: patterns.map((pattern) => plans.get(pattern.id)!),
    shifts,
    budgets: [...budgets.values()]
      .filter((entry) => entry.touched)
      .map(({ clientId, clientName, kind, label, unit, remainingBefore, remaining }) => ({
        clientId, clientName, kind, label, unit, remainingBefore, remainingAfter: remaining,
      })),
    softLimitHits,
  };
}
