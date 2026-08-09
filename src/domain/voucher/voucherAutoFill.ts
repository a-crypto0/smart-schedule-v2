// src/domain/voucher/voucherAutoFill.ts
// 바우처 조정 제안 — "이미 로드된 그 달 근무"를 기준으로 대상자별 3개 바우처
//   (활동지원=시간, 장기요양=금액, 돌봄코치=시간·연간+월60h) 의 부족/잔여를 계산하고,
//   과거 조정 이력을 학습해 근무 추가/축소/서비스 변경을 제안한다.
//
// 동선: 사용자가 먼저 패턴 적용/지난달 복사로 근무를 채운 뒤 이 계획을 연다.
//
// 잔여(> 0): extractAdjustmentTemplates가 학습한 "패턴을 벗어난 조정" 방식대로 겹치지 않는
//   빈 날짜에 근무를 추가 제안(각 바우처 한도를 넘기지 않도록).
// 초과(< 0, "부족"): 대상자별로 아래 중 하나를 선택(strategyByClient):
//   - selfPay: 초과분 근무를 자부담 서비스로 전환(바우처는 그대로, 초과만 본인 부담).
//   - reallocate: 잔여가 가장 많은(한도 대비 비율) 다른 바우처로 서비스 변경(그 한도 내에서만).
//   - trim: 초과분 조정 근무를 삭제.
//   초과분 대상은 "패턴을 벗어난 조정 근무"만, 뒤쪽(말일)부터 고른다(패턴 보존).

import { checkClientOverlap, checkWorkerOverlap, type TimeSlot } from "@/domain/schedule/overlap";
import { calcWork, getDailyLimitHours, isDailyLimitHard, ltcVisitSurchargeFactor } from "@/domain/schedule/workCalculation";
import {
  getActivitySupportEffectiveLimit,
  getSeoulHolidayExtraHours,
  isMyeongjeolMonth,
} from "@/domain/client/clientLimits";
import { calcActiveSupportCarryover, calcCareCoachAnnualStats } from "@/domain/client/carryover";
import { getBonusHoursForMonthPrefix, getHoursForMonthPrefix, buildMonthPrefix } from "@/domain/schedule/monthlyAttribution";
import {
  buildAdjustmentChecker,
  extractAdjustmentTemplates,
  type AdjustmentTemplate,
} from "@/domain/voucher/patternDeviation";
import { LTC_RATE_SERVICES } from "@/constants";
import type { Client, Pattern, Schedule, UnitPrice } from "@/types";

const ROUNDING_EPSILON = 0.01;
/** 잔여가 이 값 미만이면 채우지 않는다(시간). */
const MIN_FILL_HOURS = 0.5;
/** 돌봄코치 월 상한(시간) — 연간 한도와 별개로 월 60시간 미만만 허용.
 *  "미만"을 하드 경계로 강제하기 위해 실무상 상한을 59h로 둔다(60h 자체는 허용 안 함). */
export const CARE_COACH_MONTHLY_CAP_HOURS = 59;
export const SELF_PAY_SERVICE = "자부담";

export type VoucherKind = "activity" | "ltc" | "careCoach";
export type ShortfallStrategy = "selfPay" | "reallocate" | "trim";

const LTC_SERVICE_SET = new Set<string>(LTC_RATE_SERVICES);

function voucherKindOfService(service: string): VoucherKind | null {
  if (service === "활동지원") return "activity";
  if (service === "돌봄코치") return "careCoach";
  if (LTC_SERVICE_SET.has(service)) return "ltc";
  return null;
}

const VOUCHER_LABEL: Record<VoucherKind, string> = {
  activity: "활동지원",
  ltc: "장기요양",
  careCoach: "돌봄코치",
};

/** 재배치 시 대상 바우처의 대표 서비스(그 바우처로 서비스를 바꿀 때 사용) */
const VOUCHER_PRIMARY_SERVICE: Record<VoucherKind, string> = {
  activity: "활동지원",
  ltc: "방문요양",
  careCoach: "돌봄코치",
};

export interface VoucherFillInput {
  clients: Client[];
  year: number;
  month: number; // 1~12
  currentSchedules: Schedule[]; // 화면에 로드된 이번 달(±1일) 근무
  historySchedules: Schedule[]; // 과거 근무 (조정 이력 학습 + 이월/연간 계산)
  patterns: Pattern[];
  holidaySet: Set<string>;
  monthHolidayNames: string[];
  unitPrices: UnitPrice[];
  /** 대상자별 초과분 처리 전략 (미지정이면 "selfPay") */
  strategyByClient?: Record<string, ShortfallStrategy>;
}

export interface VoucherStatus {
  kind: VoucherKind;
  label: string;
  unit: "hours" | "won";
  limit: number;
  used: number;
  remaining: number; // + 남음 / − 초과
}

export interface ClientVoucherStatus {
  clientId: string;
  clientName: string;
  vouchers: VoucherStatus[];
  hasOver: boolean;
  strategy: ShortfallStrategy;
  suggestedAddCount: number;
  suggestedConvertCount: number; // 서비스 변경(자부담/재배치)
  suggestedRemoveCount: number;
  noHistory: boolean;
}

/** 서비스 변경(update) — 같은 문서 id에 새 서비스를 적용 */
export interface ServiceConversion {
  schedule: Schedule;
  toService: string;
  reason: string; // "자부담 전환" | "방문요양 재배치" 등
}

export interface VoucherFillPlan {
  additions: Array<Omit<Schedule, "id">>;
  conversions: ServiceConversion[];
  removals: Schedule[];
  byClient: ClientVoucherStatus[];
  conflicts: number;
}

function isLtcService(service: string): boolean {
  return LTC_SERVICE_SET.has(service);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** 장기요양 단가 조회 (SummaryPanel.lookupUnitPrice와 동일 규칙) */
function lookupUnitPrice(
  service: string,
  grade: string | undefined,
  durationMin: number,
  unitPrices: UnitPrice[],
): number {
  if (!isLtcService(service)) return 0;
  const match = unitPrices.find(
    (p) =>
      p.service === service &&
      (p.grade === grade || p.grade === "공통") &&
      p.minMinutes <= durationMin &&
      durationMin < p.maxMinutes,
  );
  return match?.basePrice ?? 0;
}

function toSlot(s: Schedule): TimeSlot {
  return {
    date: s.date,
    startTime: s.startTime,
    endTime: s.endTime,
    isOvernightEnd: s.isOvernightEnd,
    workerId: s.workerId,
    clientId: s.clientId,
    service: s.service,
    id: s.id,
  };
}

function datesForDayOfWeek(year: number, month: number, dayOfWeek: number): string[] {
  const dates: string[] = [];
  const d = new Date(year, month - 1, 1);
  while (d.getMonth() === month - 1) {
    if (d.getDay() === dayOfWeek) {
      dates.push(`${year}-${String(month).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
    }
    d.setDate(d.getDate() + 1);
  }
  return dates;
}

function computeActivityLimit(
  client: Client,
  historySchedules: Schedule[],
  year: number,
  month: number,
  monthHolidayNames: string[],
  holidaySet: Set<string>,
): number | undefined {
  const base = getActivitySupportEffectiveLimit(client);
  if (base === undefined) return undefined;
  const 복지부Base = client.활동지원Voucher?.복지부 ?? 0;
  const carryover =
    복지부Base > 0
      ? calcActiveSupportCarryover(client.id, 복지부Base, client, historySchedules, year, month, holidaySet)
      : 0;
  const holidayBonus = isMyeongjeolMonth(monthHolidayNames) ? getSeoulHolidayExtraHours(client) : 0;
  return base + carryover + holidayBonus;
}

function computeActivityUsed(
  clientSchedules: Schedule[],
  monthPrefix: string,
  holidaySet: Set<string>,
): number {
  return clientSchedules
    .filter((s) => s.service === "활동지원")
    .reduce((sum, s) => {
      return sum + getHoursForMonthPrefix(s, monthPrefix) +
        getBonusHoursForMonthPrefix(s, monthPrefix, holidaySet);
    }, 0);
}

function computeLtcUsed(
  clientSchedules: Schedule[],
  client: Client,
  monthPrefix: string,
  unitPrices: UnitPrice[],
  holidaySet: Set<string>,
): number {
  return clientSchedules
    .filter((s) => isLtcService(s.service) && s.date.startsWith(monthPrefix) && !s.isPublicHolidaySession)
    .reduce((sum, s) => {
      const durationMin = Math.round((s.hours ?? 0) * 60);
      return sum + Math.round(
        lookupUnitPrice(s.service, client.장기요양Grade, durationMin, unitPrices) *
          ltcVisitSurchargeFactor(s.service, s.date, holidaySet),
      );
    }, 0);
}

/** 돌봄코치 이번 달 사용 시간(실근무) */
function computeCareCoachMonthUsed(clientSchedules: Schedule[], monthPrefix: string): number {
  return clientSchedules
    .filter((s) => s.service === "돌봄코치")
    .reduce((sum, s) => sum + getHoursForMonthPrefix(s, monthPrefix), 0);
}

/** 대상자의 3개 바우처 상태 계산 (한도가 설정된 바우처만 포함) */
function computeVouchers(
  client: Client,
  clientSchedules: Schedule[],
  historySchedules: Schedule[],
  year: number,
  month: number,
  monthPrefix: string,
  monthHolidayNames: string[],
  unitPrices: UnitPrice[],
  holidaySet: Set<string>,
): VoucherStatus[] {
  const vouchers: VoucherStatus[] = [];

  const activityLimit = computeActivityLimit(client, historySchedules, year, month, monthHolidayNames, holidaySet);
  if (activityLimit !== undefined) {
    const used = computeActivityUsed(clientSchedules, monthPrefix, holidaySet);
    vouchers.push({
      kind: "activity", label: VOUCHER_LABEL.activity, unit: "hours",
      limit: round2(activityLimit), used: round2(used), remaining: round2(activityLimit - used),
    });
  }

  if (client.장기요양MonthlyAmount !== undefined) {
    const used = computeLtcUsed(clientSchedules, client, monthPrefix, unitPrices, holidaySet);
    vouchers.push({
      kind: "ltc", label: VOUCHER_LABEL.ltc, unit: "won",
      limit: client.장기요양MonthlyAmount, used, remaining: client.장기요양MonthlyAmount - used,
    });
  }

  if (client.돌봄코치AnnualLimit !== undefined) {
    const monthUsed = computeCareCoachMonthUsed(clientSchedules, monthPrefix);
    const monthStart = clientSchedules.filter((s) => s.date.startsWith(monthPrefix));
    const { remainingAnnual } = calcCareCoachAnnualStats(
      client.id, client.돌봄코치AnnualLimit, historySchedules, monthStart, year,
    );
    // 월 60시간 미만 + 연간 잔여 둘 다 만족해야 함 → 더 작은 쪽이 유효 잔여
    const remaining = Math.min(CARE_COACH_MONTHLY_CAP_HOURS - monthUsed, remainingAnnual);
    vouchers.push({
      kind: "careCoach", label: VOUCHER_LABEL.careCoach, unit: "hours",
      limit: CARE_COACH_MONTHLY_CAP_HOURS, used: round2(monthUsed), remaining: round2(remaining),
    });
  }

  return vouchers;
}

/** 근무 한 건이 특정 바우처를 소비하는 양(그 바우처 단위) — 미리보기 계산치 */
function costInVoucher(
  kind: VoucherKind,
  calc: { effectiveHours: number; bonusHours: number },
  service: string,
  client: Client,
  unitPrices: UnitPrice[],
  date: string,
  holidaySet: Set<string>,
): number {
  if (kind === "activity") return calc.effectiveHours + calc.bonusHours;
  if (kind === "careCoach") return calc.effectiveHours;
  return Math.round(
    lookupUnitPrice(service, client.장기요양Grade, Math.round(calc.effectiveHours * 60), unitPrices) *
      ltcVisitSurchargeFactor(service, date, holidaySet),
  );
}

/** 저장된 근무 한 건이 특정 바우처에서 차지하는 사용량 */
function shiftAmountInVoucher(
  s: Schedule,
  kind: VoucherKind,
  client: Client,
  unitPrices: UnitPrice[],
  holidaySet: Set<string>,
): number {
  if (kind === "activity") return (s.hours ?? 0) + (s.bonusHours ?? 0);
  if (kind === "careCoach") return s.hours ?? 0;
  return Math.round(
    lookupUnitPrice(s.service, client.장기요양Grade, Math.round((s.hours ?? 0) * 60), unitPrices) *
      ltcVisitSurchargeFactor(s.service, s.date, holidaySet),
  );
}

/** 재배치 대상 바우처 선택 — 잔여가 가장 많은(한도 대비 비율) 바우처 중 이 근무를 흡수 가능한 곳 */
function pickReallocationTarget(
  fromKind: VoucherKind,
  s: Schedule,
  client: Client,
  vouchers: VoucherStatus[],
  remainingByKind: Map<VoucherKind, number>,
  unitPrices: UnitPrice[],
  holidaySet: Set<string>,
): { kind: VoucherKind; service: string; cost: number } | null {
  const candidates = vouchers
    .filter((v) => v.kind !== fromKind && v.limit > 0)
    .map((v) => {
      const service = VOUCHER_PRIMARY_SERVICE[v.kind];
      const calc = calcWork(
        { date: s.date, startTime: s.startTime, endTime: s.endTime, service, isOvernightEnd: s.isOvernightEnd ?? false },
        holidaySet,
      );
      const cost = costInVoucher(v.kind, calc, service, client, unitPrices, s.date, holidaySet);
      const remaining = remainingByKind.get(v.kind) ?? 0;
      const fraction = v.limit > 0 ? remaining / v.limit : 0;
      return { kind: v.kind, service, cost, remaining, fraction };
    })
    .filter((c) => c.cost > 0 && c.cost <= c.remaining + ROUNDING_EPSILON)
    .sort((a, b) => b.fraction - a.fraction);

  const best = candidates[0];
  return best ? { kind: best.kind, service: best.service, cost: best.cost } : null;
}

export function buildVoucherFillPlan(input: VoucherFillInput): VoucherFillPlan {
  const {
    clients, year, month, currentSchedules, historySchedules, patterns,
    holidaySet, monthHolidayNames, unitPrices,
  } = input;
  const strategyByClient = input.strategyByClient ?? {};

  const monthPrefix = buildMonthPrefix(year, month);
  const isAdjusted = buildAdjustmentChecker(patterns, year, month, holidaySet);
  const allTemplates = extractAdjustmentTemplates(historySchedules, patterns);

  const additions: Array<Omit<Schedule, "id">> = [];
  const conversions: ServiceConversion[] = [];
  const removals: Schedule[] = [];
  const byClient: ClientVoucherStatus[] = [];
  let conflicts = 0;
  const now = new Date().toISOString();
  const planned: Schedule[] = [...currentSchedules];

  for (const client of clients) {
    const clientSchedules = currentSchedules.filter((s) => s.clientId === client.id);
    const vouchers = computeVouchers(
      client, clientSchedules, historySchedules, year, month, monthPrefix, monthHolidayNames, unitPrices, holidaySet,
    );
    const strategy = strategyByClient[client.id] ?? "selfPay";
    const status: ClientVoucherStatus = {
      clientId: client.id,
      clientName: client.name,
      vouchers,
      hasOver: vouchers.some((v) => v.remaining < -ROUNDING_EPSILON),
      strategy,
      suggestedAddCount: 0,
      suggestedConvertCount: 0,
      suggestedRemoveCount: 0,
      noHistory: false,
    };

    const clientTemplates = allTemplates.filter((t) => t.clientId === client.id);
    const remainingByKind = new Map<VoucherKind, number>();
    for (const v of vouchers) remainingByKind.set(v.kind, v.remaining);

    // ── 잔여 채우기 (바우처별) ──
    let anyRemainingToFill = false;
    for (const v of vouchers) {
      const threshold = v.unit === "hours" ? MIN_FILL_HOURS : 1;
      if (v.remaining < threshold) continue;
      anyRemainingToFill = true;
      const kindTemplates = clientTemplates.filter((t) => voucherKindOfService(t.service) === v.kind);
      if (kindTemplates.length === 0) continue;
      let remaining = v.remaining;
      for (const template of kindTemplates) {
        if (remaining < threshold) break;
        const added = fillFromTemplate({
          template, client, year, month, holidaySet, planned,
          kind: v.kind, remaining, threshold, unitPrices, now,
        });
        for (const item of added.items) additions.push(item);
        conflicts += added.conflicts;
        status.suggestedAddCount += added.items.length;
        remaining = added.budgetLeft;
      }
      remainingByKind.set(v.kind, remaining);
    }
    if (anyRemainingToFill && status.suggestedAddCount === 0 && !status.hasOver) {
      status.noHistory = clientTemplates.length === 0;
    }

    // ── 초과분 처리 (바우처별, 대상자 전략) ──
    for (const v of vouchers) {
      if (v.remaining >= -ROUNDING_EPSILON) continue;
      let over = -v.remaining; // 줄여야 하는 양(그 바우처 단위)
      const kindServices = v.kind === "ltc" ? LTC_SERVICE_SET : new Set([VOUCHER_PRIMARY_SERVICE[v.kind]]);

      // 초과 대상: 조정된(패턴 이탈) 근무만, 뒤쪽(말일)부터
      const overShifts = clientSchedules
        .filter((s) => kindServices.has(s.service) && s.date.startsWith(monthPrefix) && !s.isPublicHolidaySession && isAdjusted(s))
        .sort((a, b) => b.date.localeCompare(a.date) || b.startTime.localeCompare(a.startTime));

      for (const s of overShifts) {
        if (over <= ROUNDING_EPSILON) break;
        const amount = shiftAmountInVoucher(s, v.kind, client, unitPrices, holidaySet);

        if (strategy === "trim") {
          removals.push(s);
          status.suggestedRemoveCount += 1;
          over -= amount;
        } else if (strategy === "selfPay") {
          conversions.push({ schedule: s, toService: SELF_PAY_SERVICE, reason: "자부담 전환" });
          status.suggestedConvertCount += 1;
          over -= amount;
        } else {
          // reallocate: 잔여가 가장 많은(한도 대비 비율) 다른 바우처로 서비스 변경
          const target = pickReallocationTarget(v.kind, s, client, vouchers, remainingByKind, unitPrices, holidaySet);
          if (!target) continue; // 흡수 가능한 대상 없음 → 초과로 남김
          conversions.push({ schedule: s, toService: target.service, reason: `${VOUCHER_LABEL[target.kind]} 재배치` });
          status.suggestedConvertCount += 1;
          remainingByKind.set(target.kind, (remainingByKind.get(target.kind) ?? 0) - target.cost);
          over -= amount;
        }
      }
    }

    byClient.push(status);
  }

  return { additions, conversions, removals, byClient, conflicts };
}

interface FillArgs {
  template: AdjustmentTemplate;
  client: Client;
  year: number;
  month: number;
  holidaySet: Set<string>;
  planned: Schedule[];
  kind: VoucherKind;
  remaining: number;
  threshold: number;
  unitPrices: UnitPrice[];
  now: string;
}

interface FillResult {
  items: Array<Omit<Schedule, "id">>;
  conflicts: number;
  budgetLeft: number;
}

function fillFromTemplate(args: FillArgs): FillResult {
  const { template, client, year, month, holidaySet, planned, kind, unitPrices, now } = args;
  const items: Array<Omit<Schedule, "id">> = [];
  let conflicts = 0;
  let remaining = args.remaining;

  for (const date of datesForDayOfWeek(year, month, template.dayOfWeek)) {
    if (remaining < args.threshold) break;

    const calc = calcWork(
      { date, startTime: template.startTime, endTime: template.endTime, service: template.service, isOvernightEnd: template.isOvernightEnd },
      holidaySet,
    );
    const cost = costInVoucher(kind, calc, template.service, client, unitPrices, date, holidaySet);
    if (cost <= 0) continue;
    if (cost > remaining + ROUNDING_EPSILON) continue;

    const slots = planned.map(toSlot);
    const slot: TimeSlot = {
      date, startTime: template.startTime, endTime: template.endTime,
      isOvernightEnd: template.isOvernightEnd, workerId: template.workerId,
      clientId: template.clientId, service: template.service,
    };
    if (checkWorkerOverlap(slot, slots).hasOverlap || checkClientOverlap(slot, slots).hasOverlap) {
      conflicts += 1;
      continue;
    }

    const limitH = getDailyLimitHours(template.service);
    if (limitH !== undefined && isDailyLimitHard(template.service)) {
      const todayHours = planned
        .filter((s) => s.date === date && s.workerId === template.workerId && s.service === template.service)
        .reduce((sum, s) => sum + (s.hours ?? 0), 0);
      if (todayHours + calc.effectiveHours > limitH) continue;
    }

    const item: Omit<Schedule, "id"> = {
      date,
      clientId: template.clientId,
      clientName: client.name,
      service: template.service,
      workerId: template.workerId,
      workerName: template.workerName,
      startTime: template.startTime,
      endTime: template.endTime,
      hours: calc.effectiveHours,
      ...(calc.bonusHours > 0 && { bonusHours: calc.bonusHours }),
      ...(template.isOvernightEnd && { isOvernightEnd: true }),
      note: "",
      createdBy: "",
      updatedBy: "",
      createdAt: now,
      updatedAt: now,
    };
    items.push(item);
    planned.push({ id: `planned-fill-${template.clientId}-${date}-${template.startTime}`, ...item });
    remaining -= cost;
  }

  return { items, conflicts, budgetLeft: remaining };
}
