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

import {
  checkSoftDailyLimit,
  type SoftDailyLimitHit,
} from "@/domain/schedule/dailyLimitWarning";
import { checkClientOverlap, checkWorkerOverlap, type TimeSlot } from "@/domain/schedule/overlap";
import { calcWork, carryBreak, getDailyLimitHours, isDailyLimitHard, ltcVisitSurchargeFactor, matchesDailyLimitScope } from "@/domain/schedule/workCalculation";
import { buildMonthPrefix } from "@/domain/schedule/monthlyAttribution";
import { allowsPairSupport } from "@/domain/service/serviceRegistry";
import {
  buildAdjustmentChecker,
  extractAdjustmentTemplates,
  type AdjustmentTemplate,
} from "@/domain/voucher/patternDeviation";
import { isLtcRateService, lookupUnitPrice } from "@/domain/voucher/voucherPricing";
import {
  VOUCHER_LABEL,
  VOUCHER_PRIMARY_SERVICE,
  computeVouchers,
  costInVoucher,
  voucherKindOfService,
  type VoucherKind,
  type VoucherStatus,
} from "@/domain/voucher/voucherUsage";
export { CARE_COACH_MONTHLY_CAP_HOURS, type VoucherKind, type VoucherStatus } from "@/domain/voucher/voucherUsage";
import type { Client, Pattern, Schedule, UnitPrice } from "@/types";

const ROUNDING_EPSILON = 0.01;
/** 잔여가 이 값 미만이면 채우지 않는다(시간). */
const MIN_FILL_HOURS = 0.5;
export const SELF_PAY_SERVICE = "자부담";

export type ShortfallStrategy = "selfPay" | "reallocate" | "trim";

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
  /** 소프트 일일 한도(활동지원 12h·방문형 8h) 초과 — 제안은 그대로 두고 알리기만 한다. */
  softLimitHits: SoftDailyLimitHit[];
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
    // 2인 동시 지원 짝은 짝을 허용하지 않는 서비스(장기요양 등)로 옮기지 않는다 — 옮기면 표시가 빠져
    // 짝과 겹침으로 저장이 거부되고, 그때는 축소분이 이미 지워진 뒤라 적용이 반쯤만 남는다.
    .filter((v) => !s.pairSupport || allowsPairSupport(VOUCHER_PRIMARY_SERVICE[v.kind]))
    .map((v) => {
      const service = VOUCHER_PRIMARY_SERVICE[v.kind];
      const work = { date: s.date, startTime: s.startTime, endTime: s.endTime, service, isOvernightEnd: s.isOvernightEnd ?? false };
      // 지정 휴게는 옮겨 갈 서비스에서도 쓰일 때만 비용에 반영한다(저장 쪽 carryBreak와 같은 판정).
      const calc = calcWork({ ...work, ...carryBreak(s, work) }, holidaySet);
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
  // 과거 사용량은 합계일 수 있다. 학습 검증을 통과한 실제 근무만 쓰며 이번 달 조정도 재사용한다.
  const allTemplates = extractAdjustmentTemplates([...historySchedules, ...currentSchedules], patterns);

  const additions: Array<Omit<Schedule, "id">> = [];
  const conversions: ServiceConversion[] = [];
  const removals: Schedule[] = [];
  const byClient: ClientVoucherStatus[] = [];
  const softLimitHits: SoftDailyLimitHit[] = [];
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
        softLimitHits.push(...added.softLimitHits);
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
      // 장기요양은 방문요양·데이케어·방문목욕이 한 바우처를 나눠 쓴다.
      const inKind = v.kind === "ltc"
        ? isLtcRateService
        : (service: string) => service === VOUCHER_PRIMARY_SERVICE[v.kind];

      // 초과 대상: 조정된(패턴 이탈) 근무만, 뒤쪽(말일)부터
      const overShifts = clientSchedules
        .filter((s) => inKind(s.service) && s.date.startsWith(monthPrefix) && !s.isPublicHolidaySession && isAdjusted(s))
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

  return { additions, conversions, removals, byClient, conflicts, softLimitHits };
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
  softLimitHits: SoftDailyLimitHit[];
}

function fillFromTemplate(args: FillArgs): FillResult {
  const { template, client, year, month, holidaySet, planned, kind, unitPrices, now } = args;
  const items: Array<Omit<Schedule, "id">> = [];
  const softLimitHits: SoftDailyLimitHit[] = [];
  let conflicts = 0;
  let remaining = args.remaining;

  for (const date of datesForDayOfWeek(year, month, template.dayOfWeek)) {
    if (remaining < args.threshold) break;

    const work = { date, startTime: template.startTime, endTime: template.endTime, service: template.service, isOvernightEnd: template.isOvernightEnd };
    // 학습한 조정에 지정 휴게가 있었으면 그대로 싣는다 — 계산·저장이 같은 휴게를 쓴다.
    const breakFields = carryBreak(template, work);
    const calc = calcWork({ ...work, ...breakFields }, holidaySet);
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
        .filter((s) => matchesDailyLimitScope({ ...template, date }, s))
        .reduce((sum, s) => sum + (s.hours ?? 0), 0);
      if (todayHours + calc.effectiveHours > limitH) continue;
    }
    // 소프트 한도는 제안을 막지 않는다 — 넘긴 건수만 화면에 알린다.
    const softHit = checkSoftDailyLimit({ ...template, date }, calc.effectiveHours, planned);
    if (softHit) softLimitHits.push(softHit);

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
      ...breakFields,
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

  return { items, conflicts, budgetLeft: remaining, softLimitHits };
}
