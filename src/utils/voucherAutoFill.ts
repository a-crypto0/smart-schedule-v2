// src/utils/voucherAutoFill.ts
// 바우처 조정 제안 — "이미 로드된 그 달 근무"를 기준으로 대상자별 바우처(활동지원=시간,
// 장기요양=금액)의 부족/잔여를 계산하고, 과거 조정 이력을 학습해 근무 추가/축소를 제안한다.
//
// 동선: 사용자가 먼저 패턴 적용/지난달 복사로 근무를 채운 뒤 이 계획을 연다.
// 자동 채우기가 패턴을 직접 전개하지 않는다 — 화면에 올라온 근무를 분석·제안한다.
//
// 잔여(시간/금액) > 0: extractAdjustmentTemplates가 학습한 "패턴을 벗어난 조정" 방식대로
//   겹치지 않는 빈 날짜에 근무를 추가 제안(잔여 소진까지, 초과하지 않도록).
// 초과(잔여 < 0): 패턴을 최대한 해치지 않도록 "조정된(패턴 이탈) 근무"만 뒤쪽(말일)부터
//   축소 제안. 조정 근무를 다 빼도 초과면 더 빼지 않고 초과로 표시(수기 개입).

import { checkClientOverlap, checkWorkerOverlap, type TimeSlot } from "./overlap";
import { calcWork, getDailyLimitHours, isDailyLimitHard } from "./workCalculation";
import {
  getActivitySupportEffectiveLimit,
  getSeoulHolidayExtraHours,
  isMyeongjeolMonth,
} from "./clientLimits";
import { calcActiveSupportCarryover } from "./carryover";
import { getHoursForMonthPrefix, buildMonthPrefix } from "./monthlyAttribution";
import {
  buildAdjustmentChecker,
  extractAdjustmentTemplates,
  type AdjustmentTemplate,
} from "./patternDeviation";
import { LTC_RATE_SERVICES } from "@/constants";
import type { Client, Pattern, Schedule, UnitPrice } from "@/types";

const ROUNDING_EPSILON = 0.01;
/** 잔여가 이 값 미만이면 채우지 않는다(잔여 없음으로 간주). */
const MIN_FILL_HOURS = 0.5;

export interface VoucherFillInput {
  clients: Client[]; // 제안 대상 대상자(선택된 대상자)
  year: number;
  month: number; // 1~12
  /** 화면에 로드된 이번 달(±1일) 근무 */
  currentSchedules: Schedule[];
  /** 과거 근무 (조정 이력 학습용) */
  historySchedules: Schedule[];
  /** 활성 패턴 (조정 학습·강조 기준) */
  patterns: Pattern[];
  holidaySet: Set<string>;
  /** 이번 달 공휴일 명칭 (서울시 명절 추가 판정용) */
  monthHolidayNames: string[];
  /** 금액(장기요양) 계산용 단가표 */
  unitPrices: UnitPrice[];
}

export interface ClientVoucherStatus {
  clientId: string;
  clientName: string;
  // 활동지원(시간)
  activityLimitHours?: number; // 유효 한도(확장형 차감 + 이월 + 명절)
  activityUsedHours: number;
  activityRemainingHours?: number; // + 남음 / − 초과 (한도 미설정이면 undefined)
  // 장기요양(금액, 원)
  ltcMonthlyAmount?: number;
  ltcUsedAmount: number;
  ltcRemainingAmount?: number;
  suggestedAddCount: number;
  suggestedRemoveCount: number;
  /** 잔여가 있으나 과거 조정 이력이 없어 제안을 못한 경우 */
  noHistory: boolean;
}

export interface VoucherFillPlan {
  /** 추가 예정 (저장용 — hours/bonusHours는 calcWork 반영) */
  items: Array<Omit<Schedule, "id">>;
  /** 축소(삭제) 예정 근무 */
  removals: Schedule[];
  byClient: ClientVoucherStatus[];
  /** 겹침 등으로 배치하지 못한 후보 수 */
  conflicts: number;
}

function isLtcService(service: string): boolean {
  return (LTC_RATE_SERVICES as readonly string[]).includes(service);
}

/** 장기요양 단가 조회 (SummaryPanel.lookupUnitPrice와 동일 규칙 — 순수 복제) */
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

/** 대상 월에서 해당 요일에 해당하는 날짜(오름차순) */
function datesForDayOfWeek(year: number, month: number, dayOfWeek: number): string[] {
  const dates: string[] = [];
  const d = new Date(year, month - 1, 1);
  while (d.getMonth() === month - 1) {
    if (d.getDay() === dayOfWeek) {
      dates.push(
        `${year}-${String(month).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
      );
    }
    d.setDate(d.getDate() + 1);
  }
  return dates;
}

/**
 * 활동지원(시간) 유효 한도 = 확장형 차감 한도 + 복지부 이월 + 서울시 명절 추가.
 * 한도 미설정이면 undefined.
 */
function computeActivityLimit(
  client: Client,
  historySchedules: Schedule[],
  year: number,
  month: number,
  monthHolidayNames: string[],
): number | undefined {
  const base = getActivitySupportEffectiveLimit(client);
  if (base === undefined) return undefined;
  const 복지부Base = client.활동지원Voucher?.복지부 ?? 0;
  const carryover =
    복지부Base > 0
      ? calcActiveSupportCarryover(client.id, 복지부Base, client, historySchedules, year, month)
      : 0;
  const holidayBonus = isMyeongjeolMonth(monthHolidayNames)
    ? getSeoulHolidayExtraHours(client)
    : 0;
  return base + carryover + holidayBonus;
}

/** 활동지원 사용 시간 = 자정 분할 실근무(이번 달 귀속) + 가산(시작일이 이번 달) */
function computeActivityUsed(clientSchedules: Schedule[], monthPrefix: string): number {
  return clientSchedules
    .filter((s) => s.service === "활동지원")
    .reduce((sum, s) => {
      const bonus = s.date.startsWith(monthPrefix) ? s.bonusHours ?? 0 : 0;
      return sum + getHoursForMonthPrefix(s, monthPrefix) + bonus;
    }, 0);
}

/** 장기요양 사용 금액 = 이번 달 시작 LTC 근무의 단가 합 */
function computeLtcUsed(
  clientSchedules: Schedule[],
  client: Client,
  monthPrefix: string,
  unitPrices: UnitPrice[],
): number {
  return clientSchedules
    .filter((s) => isLtcService(s.service) && s.date.startsWith(monthPrefix) && !s.isPublicHolidaySession)
    .reduce((sum, s) => {
      const durationMin = Math.round((s.hours ?? 0) * 60);
      return sum + lookupUnitPrice(s.service, client.장기요양Grade, durationMin, unitPrices);
    }, 0);
}

export function buildVoucherFillPlan(input: VoucherFillInput): VoucherFillPlan {
  const {
    clients,
    year,
    month,
    currentSchedules,
    historySchedules,
    patterns,
    holidaySet,
    monthHolidayNames,
    unitPrices,
  } = input;

  const monthPrefix = buildMonthPrefix(year, month);
  const isAdjusted = buildAdjustmentChecker(patterns, year, month, holidaySet);
  const allTemplates = extractAdjustmentTemplates(historySchedules, patterns);

  const items: Array<Omit<Schedule, "id">> = [];
  const removals: Schedule[] = [];
  const byClient: ClientVoucherStatus[] = [];
  let conflicts = 0;
  const now = new Date().toISOString();

  // planned = 겹침 검사용 누적 근무 목록 (기존 + 이번에 추가한 것)
  const planned: Schedule[] = [...currentSchedules];

  for (const client of clients) {
    const clientSchedules = currentSchedules.filter((s) => s.clientId === client.id);

    const activityLimit = computeActivityLimit(client, historySchedules, year, month, monthHolidayNames);
    const activityUsed = computeActivityUsed(clientSchedules, monthPrefix);
    const activityRemaining =
      activityLimit === undefined
        ? undefined
        : Math.round((activityLimit - activityUsed) * 100) / 100;

    const ltcAmount = client.장기요양MonthlyAmount;
    const ltcUsed = computeLtcUsed(clientSchedules, client, monthPrefix, unitPrices);
    const ltcRemaining = ltcAmount === undefined ? undefined : ltcAmount - ltcUsed;

    const status: ClientVoucherStatus = {
      clientId: client.id,
      clientName: client.name,
      activityLimitHours: activityLimit,
      activityUsedHours: Math.round(activityUsed * 100) / 100,
      activityRemainingHours: activityRemaining,
      ltcMonthlyAmount: ltcAmount,
      ltcUsedAmount: ltcUsed,
      ltcRemainingAmount: ltcRemaining,
      suggestedAddCount: 0,
      suggestedRemoveCount: 0,
      noHistory: false,
    };

    const clientTemplates = allTemplates.filter((t) => t.clientId === client.id);

    // ── 활동지원(시간) 채우기 ──
    if (activityRemaining !== undefined && activityRemaining >= MIN_FILL_HOURS) {
      const activityTemplates = clientTemplates.filter((t) => t.service === "활동지원");
      if (activityTemplates.length === 0) {
        status.noHistory = true;
      } else {
        let remaining = activityRemaining;
        for (const template of activityTemplates) {
          if (remaining < MIN_FILL_HOURS) break;
          const added = fillFromTemplate({
            template,
            client,
            year,
            month,
            holidaySet,
            planned,
            budget: { kind: "hours", remaining },
            unitPrices,
            now,
          });
          for (const item of added.items) items.push(item);
          conflicts += added.conflicts;
          status.suggestedAddCount += added.items.length;
          remaining = added.budgetLeft;
        }
      }
    }

    // ── 장기요양(금액) 채우기 ──
    if (ltcRemaining !== undefined && ltcRemaining > 0) {
      const ltcTemplates = clientTemplates.filter((t) => isLtcService(t.service));
      if (ltcTemplates.length === 0 && status.suggestedAddCount === 0) {
        // 활동지원도 못 채웠고 LTC 이력도 없으면 이력 없음 표시
        if (activityRemaining === undefined || activityRemaining < MIN_FILL_HOURS) {
          status.noHistory = true;
        }
      }
      let remaining = ltcRemaining;
      for (const template of ltcTemplates) {
        if (remaining <= 0) break;
        const added = fillFromTemplate({
          template,
          client,
          year,
          month,
          holidaySet,
          planned,
          budget: { kind: "amount", remaining },
          unitPrices,
          now,
        });
        for (const item of added.items) items.push(item);
        conflicts += added.conflicts;
        status.suggestedAddCount += added.items.length;
        remaining = added.budgetLeft;
      }
    }

    // ── 초과 축소 (활동지원 시간) ── 조정된 근무만 뒤쪽부터
    if (activityRemaining !== undefined && activityRemaining < -ROUNDING_EPSILON) {
      let over = -activityRemaining; // 줄여야 하는 시간
      const adjustedActivity = clientSchedules
        .filter((s) => s.service === "활동지원" && s.date.startsWith(monthPrefix) && isAdjusted(s))
        .sort((a, b) => b.date.localeCompare(a.date) || b.startTime.localeCompare(a.startTime));
      for (const s of adjustedActivity) {
        if (over <= ROUNDING_EPSILON) break;
        removals.push(s);
        status.suggestedRemoveCount += 1;
        over -= getHoursForMonthPrefix(s, monthPrefix) + (s.bonusHours ?? 0);
      }
    }

    byClient.push(status);
  }

  return { items, removals, byClient, conflicts };
}

interface FillArgs {
  template: AdjustmentTemplate;
  client: Client;
  year: number;
  month: number;
  holidaySet: Set<string>;
  planned: Schedule[]; // 변경됨(추가 시 push)
  budget: { kind: "hours" | "amount"; remaining: number };
  unitPrices: UnitPrice[];
  now: string;
}

interface FillResult {
  items: Array<Omit<Schedule, "id">>;
  conflicts: number;
  budgetLeft: number;
}

/** 한 조정 템플릿을 대상 월의 빈 날짜에 잔여 예산 소진까지 배치한다. */
function fillFromTemplate(args: FillArgs): FillResult {
  const { template, client, year, month, holidaySet, planned, budget, unitPrices, now } = args;
  const items: Array<Omit<Schedule, "id">> = [];
  let conflicts = 0;
  let remaining = budget.remaining;

  for (const date of datesForDayOfWeek(year, month, template.dayOfWeek)) {
    if (
      (budget.kind === "hours" && remaining < MIN_FILL_HOURS) ||
      (budget.kind === "amount" && remaining <= 0)
    ) {
      break;
    }

    const calc = calcWork(
      {
        date,
        startTime: template.startTime,
        endTime: template.endTime,
        service: template.service,
        isOvernightEnd: template.isOvernightEnd,
      },
      holidaySet,
    );

    // 예산 초과 방지 — 이 근무를 넣으면 잔여를 넘기면 건너뛴다.
    const cost =
      budget.kind === "hours"
        ? calc.effectiveHours + calc.bonusHours
        : lookupUnitPrice(
            template.service,
            client.장기요양Grade,
            Math.round(calc.effectiveHours * 60),
            unitPrices,
          );
    if (cost <= 0) continue;
    if (cost > remaining + ROUNDING_EPSILON) continue;

    // 겹침 검사 (같은 인력·같은 대상자)
    const slots = planned.map(toSlot);
    const slot: TimeSlot = {
      date,
      startTime: template.startTime,
      endTime: template.endTime,
      isOvernightEnd: template.isOvernightEnd,
      workerId: template.workerId,
      clientId: template.clientId,
      service: template.service,
    };
    if (
      checkWorkerOverlap(slot, slots).hasOverlap ||
      checkClientOverlap(slot, slots).hasOverlap
    ) {
      conflicts += 1;
      continue;
    }

    // 시니어 일일 하드 한도 사전 검사 (활동지원 자동 채우기에는 해당 없음이나 안전상 유지)
    const limitH = getDailyLimitHours(template.service);
    if (limitH !== undefined && isDailyLimitHard(template.service)) {
      const todayHours = planned
        .filter(
          (s) =>
            s.date === date && s.workerId === template.workerId && s.service === template.service,
        )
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
