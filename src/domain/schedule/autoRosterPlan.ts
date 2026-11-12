// src/domain/schedule/autoRosterPlan.ts
// 월 근무표 자동 생성 — 후보를 날짜 순으로 하나씩 놓아 보며 되는 것만 남긴다.
//
// 탐욕(greedy)이다. 최적해를 찾지 않는다. 목표가 "가장 좋은 근무표"가 아니라 "사람이 손볼
// 거리를 줄인 초안"이고, 결과가 매번 같아야 검토를 신뢰할 수 있기 때문이다. 지역 탐색을
// 넣으면 같은 입력에 다른 결과가 나와 "아까랑 다른데?"가 되고, 그 순간 사람은 전부 다시 본다.
//
// 두 가지를 만든다.
//   1안 — 활성 패턴만 재현한다. 기존 근무를 하나도 건드리지 않는다.
//   2안 — 1안 뒤에도 **소멸 배정** 잔여가 임계치 이상일 때만. 과거 이력·이용 가능 시간대로
//         더 채우고, 담당 인력이 안 되는 날은 다른 인력으로 대체한다.
//
// 채우는 순서는 **소멸분 먼저**다. 복지부 활동지원은 다음 달로 이월되지만 서울시·지역구·
// 장기요양은 그 달에 사라진다. 남는 게 같은 1시간이라도 소멸분을 먼저 쓰는 쪽이 이득이다.

import {
  buildClientCandidates,
  dedupeCandidates,
  isWithinMonth,
  type CandidateWithReason,
} from "@/domain/schedule/autoRosterCandidates";
import {
  buildWorkerWeeklyMinutes,
  checkCandidate,
  type ConstraintContext,
} from "@/domain/schedule/autoRosterConstraints";
import { inferSessionMinutes } from "@/domain/schedule/sessionLength";
import { isWorkerAvailable } from "@/domain/schedule/availability";
import { buildMonthPrefix } from "@/domain/schedule/monthlyAttribution";
import { mergeAnnualUsageContext } from "@/domain/schedule/monthlyUsage";
import { weekKey } from "@/domain/coach/coachAutoRoster";
import {
  computeVouchers,
  costInVoucher,
  voucherKindOfService,
  type VoucherKind,
  type VoucherStatus,
} from "@/domain/voucher/voucherUsage";
import type {
  AutoRosterInput,
  AutoRosterPlan,
  AutoRosterStage,
  BudgetDelta,
  PlannedItem,
  SkipReason,
  SkippedItem,
  WeeklyWarning,
} from "@/domain/schedule/autoRosterTypes";
import type { SoftDailyLimitHit } from "@/domain/schedule/dailyLimitWarning";
import type { Client, Schedule, WorkerAxisShift } from "@/types";

const DEFAULT_SAFETY_RATIO = 0.02;
const DEFAULT_WEEKLY_LIMIT_MINUTES = 52 * 60;
const DEFAULT_STAGE2_THRESHOLD_HOURS = 4;
const ROUNDING_EPSILON = 0.01;

/** 이월되지 않고 그 달에 사라지는 바우처인가. */
function isExpiring(kind: VoucherKind, client: Client): boolean {
  // 활동지원은 복지부분만 이월된다 — 서울시·지역구가 섞여 있으면 그만큼은 소멸분이다.
  if (kind === "activity") {
    const voucher = client.활동지원Voucher;
    const carried = voucher?.복지부 ?? 0;
    const total = (voucher?.복지부 ?? 0) + (voucher?.서울시 ?? 0) + (voucher?.지역구 ?? 0);
    return total > carried; // 이월 안 되는 재원이 하나라도 있으면 소멸분이 있다
  }
  // 장기요양(월 금액)·돌봄코치(월 상한)는 그 달에 사라진다.
  return true;
}

interface BudgetEntry {
  clientId: string;
  clientName: string;
  kind: VoucherKind;
  label: string;
  unit: "hours" | "won";
  before: number;
  remaining: number;
  /** 안전 여유를 뺀 실제로 쓸 수 있는 양 */
  usable: number;
  expiring: boolean;
  touched: boolean;
}

const budgetKey = (clientId: string, kind: VoucherKind) => `${clientId}:${kind}`;

function seedBudgets(
  input: AutoRosterInput,
  safetyRatio: number,
): Map<string, BudgetEntry> {
  const monthPrefix = buildMonthPrefix(input.year, input.month);
  const budgets = new Map<string, BudgetEntry>();

  for (const client of input.clients) {
    const clientSchedules = input.existingSchedules.filter((s) => s.clientId === client.id);
    const vouchers: VoucherStatus[] = computeVouchers(
      client, clientSchedules, input.historySchedules, input.year, input.month,
      monthPrefix, input.monthHolidayNames, input.unitPrices, input.holidaySet,
    );
    for (const voucher of vouchers) {
      // ⚠️ 안전 여유. 가산은 서버가 근무자·하루 4시간 공유 캡으로 재배분하므로 여기 계산은
      // 추정치다. 가득 채우면 저장 후 체계적으로 배정 초과가 난다.
      const usable = voucher.remaining > 0
        ? voucher.remaining * (1 - safetyRatio)
        : voucher.remaining;
      budgets.set(budgetKey(client.id, voucher.kind), {
        clientId: client.id,
        clientName: client.name,
        kind: voucher.kind,
        label: voucher.label,
        unit: voucher.unit,
        before: voucher.remaining,
        remaining: voucher.remaining,
        usable,
        expiring: isExpiring(voucher.kind, client),
        touched: false,
      });
    }
  }
  return budgets;
}

/**
 * 배정 현황을 **전부** 돌려준다 — 쓴 것만 거르지 않는다.
 * ⚠️ 한 건도 못 만든 대상자를 빼면 안 된다. 잔여가 통째로 남아 있다는 뜻이라,
 * 화면이 가장 먼저 보여줘야 할 행이고 2안을 만들지 정하는 근거이기도 하다.
 */
function toBudgetDeltas(budgets: Map<string, BudgetEntry>): BudgetDelta[] {
  return [...budgets.values()]
    .map(({ clientId, clientName, kind, label, unit, before, remaining, expiring }) => ({
      clientId, clientName, kind, label, unit, before, after: remaining, expiring,
    }))
    .sort((a, b) => {
      if (a.expiring !== b.expiring) return a.expiring ? -1 : 1;
      return b.after - a.after;
    });
}

/**
 * 소멸분 먼저. 같은 대상자 안에서 여러 바우처가 후보를 다툴 때의 순서다.
 * 소멸 여부가 같으면 잔여가 많은 쪽부터 — 남을 위험이 큰 쪽을 먼저 줄인다.
 */
function budgetPriority(a: BudgetEntry, b: BudgetEntry): number {
  if (a.expiring !== b.expiring) return a.expiring ? -1 : 1;
  return b.remaining - a.remaining;
}

function toSchedule(item: PlannedItem, clientName: string, workerName: string, hours: number, bonusHours: number): Schedule {
  const { write } = item;
  return {
    id: `planned-${write.clientId}-${write.date}-${write.startTime}`,
    date: write.date,
    clientId: write.clientId,
    clientName,
    service: write.service,
    workerId: write.workerId,
    workerName,
    startTime: write.startTime,
    endTime: write.endTime,
    hours,
    ...(bonusHours > 0 && { bonusHours }),
    ...(write.isOvernightEnd && { isOvernightEnd: true }),
    ...(write.breakStart && write.breakEnd && { breakStart: write.breakStart, breakEnd: write.breakEnd }),
    note: "",
    createdBy: "",
    updatedBy: "",
    createdAt: "",
    updatedAt: "",
  };
}

interface RunArgs {
  input: AutoRosterInput;
  /** 패턴 후보만 쓸 것인가(1안) */
  patternOnly: boolean;
  /** 담당 인력이 안 되는 날 다른 인력으로 대체할 것인가(2안) */
  allowSubstitute: boolean;
}

function runStage(args: RunArgs): AutoRosterStage {
  const { input, patternOnly, allowSubstitute } = args;
  const options = input.options ?? {};
  const safetyRatio = options.budgetSafetyRatio ?? DEFAULT_SAFETY_RATIO;
  const weeklyLimitMinutes = options.weeklyLimitMinutes ?? DEFAULT_WEEKLY_LIMIT_MINUTES;

  const clientsById = new Map(input.clients.map((client) => [client.id, client]));
  const workersById = new Map(input.workers.map((worker) => [worker.id, worker]));
  const lockedIds = new Set(input.lockedScheduleIds ?? []);

  const budgets = seedBudgets(input, safetyRatio);
  const planned: Schedule[] = [...input.existingSchedules];
  const workerAxis: WorkerAxisShift[] = [...input.workerAxisShifts];
  const weeklyMinutes = buildWorkerWeeklyMinutes(input.workerAxisShifts);
  const careCoachAnnual: Schedule[] = mergeAnnualUsageContext(input.historySchedules, input.existingSchedules);
  const learningSchedules = [...input.historySchedules, ...input.existingSchedules];

  const additions: PlannedItem[] = [];
  const skipped: SkippedItem[] = [];
  const softLimitHits: SoftDailyLimitHit[] = [];

  // 후보를 대상자별로 만들고 전부 합쳐 **날짜 순**으로 순회한다.
  const allCandidates: CandidateWithReason[] = [];
  for (const client of input.clients) {
    const clientPatterns = input.patterns.filter((p) => p.clientId === client.id && p.isActive);
    // 이용 가능 시간대 후보에 쓸 담당 인력·서비스 — 담당 중 첫 번째와 한도가 설정된 서비스.
    const fallbackWorkerId = client.assignedStaffIds
      ?.find((id) => workersById.has(id));
    const fallbackService = pickFallbackService(client);

    const candidates = buildClientCandidates({
      client,
      patterns: clientPatterns,
      historySchedules: learningSchedules,
      year: input.year,
      month: input.month,
      holidaySet: input.holidaySet,
      ...(fallbackWorkerId && { fallbackWorkerId }),
      ...(fallbackService && { fallbackService }),
    });

    // 신규 대상자인데 1회 이용시간을 정할 근거가 아예 없으면 그 사실을 알린다.
    if (candidates.length === 0 && clientPatterns.length === 0) {
      const sessionMinutes = inferSessionMinutes(
        client.id, input.patterns, learningSchedules, client,
      );
      const reason: SkipReason = sessionMinutes === undefined
        ? "no-session-length"
        : fallbackWorkerId === undefined ? "no-worker" : "no-session-length";
      skipped.push({
        date: `${input.year}-${String(input.month).padStart(2, "0")}`,
        clientId: client.id,
        clientName: client.name,
        reason,
      });
    }

    allCandidates.push(...(patternOnly ? candidates.filter((c) => c.fromPattern) : candidates));
  }

  const ordered = dedupeCandidates(allCandidates).sort((a, b) => {
    const byDate = a.candidate.date.localeCompare(b.candidate.date);
    if (byDate !== 0) return byDate;
    if (a.fromPattern !== b.fromPattern) return a.fromPattern ? -1 : 1;
    // 같은 날짜·근거면 소멸 배정이 많은 대상자 먼저 — 사라질 시간을 먼저 쓴다.
    const aBudget = pickBudget(budgets, a.candidate.clientId, a.candidate.service);
    const bBudget = pickBudget(budgets, b.candidate.clientId, b.candidate.service);
    if (aBudget && bBudget) {
      const byPriority = budgetPriority(aBudget, bBudget);
      if (byPriority !== 0) return byPriority;
    }
    return a.candidate.startTime.localeCompare(b.candidate.startTime);
  });

  const context: ConstraintContext = {
    planned,
    workerAxis,
    clientsById,
    holidaySet: input.holidaySet,
    monthAvailability: input.monthAvailability,
    weeklyByWorker: input.weeklyByWorker,
    careCoachAnnual,
    weeklyLimitMinutes,
  };

  for (const item of ordered) {
    const { candidate } = item;
    if (!isWithinMonth(candidate.date, input.year, input.month)) continue;

    const client = clientsById.get(candidate.clientId);
    const clientName = client?.name ?? candidate.clientId;

    // 이미 같은 자리에 (잠긴) 근무가 있으면 건드리지 않는다.
    const existing = planned.find((schedule) =>
      schedule.date === candidate.date &&
      schedule.clientId === candidate.clientId &&
      schedule.startTime === candidate.startTime &&
      schedule.service === candidate.service);
    if (existing) {
      if (lockedIds.has(existing.id)) {
        skipped.push({ date: candidate.date, clientId: candidate.clientId, clientName, reason: "locked" });
      }
      continue; // 이미 있는 근무는 다시 만들지 않는다(중복 생성 방지)
    }

    let check = checkCandidate(candidate, context, weeklyMinutes);
    let usedWorkerId = candidate.workerId;
    let replacedWorkerId: string | undefined;

    // 2안에서만: 담당 인력이 안 되면 같은 대상자를 담당하는 다른 인력을 찾는다.
    if (!check.ok && allowSubstitute && check.reason === "worker-unavailable") {
      const substitute = findSubstitute(candidate, client, input, context, weeklyMinutes, workersById);
      if (substitute) {
        usedWorkerId = substitute.workerId;
        replacedWorkerId = candidate.workerId;
        check = substitute.check;
      }
    }

    if (!check.ok || !check.calc) {
      skipped.push({ date: candidate.date, clientId: candidate.clientId, clientName, reason: check.reason ?? "no-worker" });
      continue;
    }

    // 배정(바우처) — 마지막에 본다. 여기까지 온 후보만 예산을 소비한다.
    const kind = voucherKindOfService(candidate.service);
    const budget = kind ? budgets.get(budgetKey(candidate.clientId, kind)) : undefined;
    let cost = 0;
    if (kind && budget && client) {
      cost = costInVoucher(
        kind, check.calc, candidate.service, client, input.unitPrices, candidate.date, input.holidaySet,
      );
      // 단가표가 없으면 cost가 0으로 나온다 — "소비량을 모른다"는 뜻이라 막지 않는다.
      if (cost > 0 && cost > budget.usable + ROUNDING_EPSILON) {
        skipped.push({ date: candidate.date, clientId: candidate.clientId, clientName, reason: "budget-exhausted" });
        continue;
      }
    }

    const worker = workersById.get(usedWorkerId);
    const plannedItem: PlannedItem = {
      write: {
        date: candidate.date,
        clientId: candidate.clientId,
        service: candidate.service,
        workerId: usedWorkerId,
        startTime: candidate.startTime,
        endTime: candidate.endTime,
        note: "",
        ...(candidate.isOvernightEnd && { isOvernightEnd: true }),
        // 과거 이력 후보의 지정 휴게 — 판정(check.calc)과 저장이 같은 휴게를 쓴다.
        ...(candidate.breakStart && candidate.breakEnd && { breakStart: candidate.breakStart, breakEnd: candidate.breakEnd }),
      },
      reason: replacedWorkerId
        ? `${item.reason} · 대체 배정`
        : item.reason,
      ...(replacedWorkerId && { replacedWorkerId }),
    };
    additions.push(plannedItem);
    // 제안에 남은 근무의 경고만 센다 — 배정에서 걸러진 후보의 경고를 세면 화면이 틀린다.
    if (check.softLimitHit) softLimitHits.push(check.softLimitHit);

    // 다음 후보 판정에 반영한다 — 이걸 빠뜨리면 같은 시간에 두 건이 겹쳐 나온다.
    const shift = toSchedule(plannedItem, clientName, worker?.name ?? usedWorkerId, check.calc.effectiveHours, check.calc.bonusHours);
    planned.push(shift);
    workerAxis.push({
      id: shift.id,
      date: shift.date,
      workerId: usedWorkerId,
      startTime: shift.startTime,
      endTime: shift.endTime,
      ...(shift.isOvernightEnd && { isOvernightEnd: true }),
      service: shift.service,
      hours: shift.hours,
    });
    if (candidate.service === "돌봄코치") careCoachAnnual.push(shift);

    const weekKeyValue = `${usedWorkerId}|${weekKey(candidate.date)}`;
    weeklyMinutes.set(
      weekKeyValue,
      (weeklyMinutes.get(weekKeyValue) ?? 0) + Math.round(check.calc.effectiveHours * 60),
    );

    if (budget && cost > 0) {
      budget.remaining = Math.round((budget.remaining - cost) * 100) / 100;
      budget.usable = Math.round((budget.usable - cost) * 100) / 100;
      budget.touched = true;
    }
  }

  return {
    additions,
    skipped,
    budgets: toBudgetDeltas(budgets),
    weeklyWarnings: collectWeeklyWarnings(weeklyMinutes, workersById, weeklyLimitMinutes),
    softLimitHits,
  };
}

/** 배정이 설정된 서비스 중 하나 — 이용 가능 시간대 후보에 쓸 서비스를 고른다. */
function pickFallbackService(client: Client): string | undefined {
  if (client.serviceLimits?.["활동지원"] !== undefined) return "활동지원";
  if (client.장기요양MonthlyAmount !== undefined) return "방문요양";
  if (client.돌봄코치AnnualLimit !== undefined) return "돌봄코치";
  return undefined;
}

function pickBudget(
  budgets: Map<string, BudgetEntry>,
  clientId: string,
  service: string,
): BudgetEntry | undefined {
  const kind = voucherKindOfService(service);
  return kind ? budgets.get(budgetKey(clientId, kind)) : undefined;
}

/**
 * 담당 인력 중 그날 가능한 다른 사람을 찾는다.
 * 우선순위: 그 주 근로가 적은 순 → 이름순(결정적). coachAutoRoster의 규칙과 같다.
 * ⚠️ **담당(assignedStaffIds) 밖으로는 나가지 않는다** — 모르는 사람이 배정되면
 * 사회복지사가 제안을 통째로 못 믿는다.
 */
function findSubstitute(
  candidate: { date: string; clientId: string; service: string; startTime: string; endTime: string; isOvernightEnd: boolean; workerId: string },
  client: Client | undefined,
  input: AutoRosterInput,
  context: ConstraintContext,
  weeklyMinutes: Map<string, number>,
  workersById: Map<string, { id: string; name: string }>,
): { workerId: string; check: ReturnType<typeof checkCandidate> } | null {
  const pool = (client?.assignedStaffIds ?? [])
    .filter((id) => id !== candidate.workerId && workersById.has(id))
    .filter((id) => isWorkerAvailable(
      id, candidate.date, candidate.startTime, candidate.endTime,
      candidate.isOvernightEnd, input.monthAvailability, input.weeklyByWorker[id],
    ).ok)
    .sort((a, b) => {
      const aLoad = weeklyMinutes.get(`${a}|${weekKey(candidate.date)}`) ?? 0;
      const bLoad = weeklyMinutes.get(`${b}|${weekKey(candidate.date)}`) ?? 0;
      if (aLoad !== bLoad) return aLoad - bLoad;
      const aName = workersById.get(a)?.name ?? a;
      const bName = workersById.get(b)?.name ?? b;
      return aName.localeCompare(bName, "ko");
    });

  for (const workerId of pool) {
    const check = checkCandidate({ ...candidate, workerId }, context, weeklyMinutes);
    if (check.ok) return { workerId, check };
  }
  return null;
}

function collectWeeklyWarnings(
  weeklyMinutes: Map<string, number>,
  workersById: Map<string, { id: string; name: string }>,
  limit: number,
): WeeklyWarning[] {
  const warnings: WeeklyWarning[] = [];
  for (const [key, minutes] of weeklyMinutes) {
    if (minutes <= limit) continue;
    const [workerId, weekKeyValue] = key.split("|");
    warnings.push({
      workerId,
      workerName: workersById.get(workerId)?.name ?? workerId,
      weekKey: weekKeyValue,
      minutes,
    });
  }
  return warnings.sort((a, b) => b.minutes - a.minutes);
}

/** 1안 뒤에 남은 **소멸** 배정 잔여(시간 단위 바우처만). 2안을 만들지 정하는 값이다. */
function remainingExpiringHours(stage: AutoRosterStage): number {
  return stage.budgets
    .filter((budget) => budget.expiring && budget.unit === "hours" && budget.after > 0)
    .reduce((sum, budget) => sum + budget.after, 0);
}

export function buildAutoRosterPlan(input: AutoRosterInput): AutoRosterPlan {
  const stage1 = runStage({ input, patternOnly: true, allowSubstitute: false });

  const threshold = input.options?.stage2ThresholdHours ?? DEFAULT_STAGE2_THRESHOLD_HOURS;
  const needsStage2 = remainingExpiringHours(stage1) >= threshold;

  return {
    stage1,
    stage2: needsStage2 ? runStage({ input, patternOnly: false, allowSubstitute: true }) : null,
  };
}
