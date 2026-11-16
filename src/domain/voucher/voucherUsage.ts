// src/domain/voucher/voucherUsage.ts
// 대상자의 바우처 3종 상태 — "얼마가 배정됐고 얼마를 썼고 얼마가 남았나".
//
//   활동지원   : 시간. 월 한도 + 복지부 이월 + 서울시 명절 추가
//                (주간활동 확장형은 그 해의 차감 시간을 복지부에서 뺀다 — 한도와 이월 모두, A2-002)
//   장기요양   : 금액(원). 단가표 × 방문요양 가산 배수
//   돌봄코치   : 시간. 연간 한도와 월 상한(60h 미만) 중 **더 작은 쪽**이 유효 잔여
//
// 제안 로직(voucherAutoFill)에서 분리했다 — "현재 상태"와 "무엇을 제안할까"는 축이 다르고,
// 상태 쪽은 현황 패널 같은 다른 소비처에서도 읽을 수 있는 값이다.
import { ltcVisitSurchargeFactor } from "@/domain/schedule/workCalculation";
import {
  getActivitySupportEffectiveLimit,
  getSeoulHolidayExtraHours,
  isMyeongjeolMonth,
} from "@/domain/client/clientLimits";
import { calcActiveSupportCarryover } from "@/domain/client/carryover";
import { calcCareCoachAnnualStats } from "@/domain/schedule/careCoachLimit";
import { getBonusHoursForMonthPrefix, getHoursForMonthPrefix } from "@/domain/schedule/monthlyAttribution";
import { isLtcRateService, lookupUnitPrice } from "@/domain/service/voucherPricing";
import { voucherKindOfService } from "@/domain/service/serviceRegistry";
import type { Client, Schedule, UnitPrice } from "@/types";

/** 돌봄코치 월 상한(시간) — 연간 한도와 별개로 월 60시간 미만만 허용.
 *  "미만"을 하드 경계로 강제하기 위해 실무상 상한을 59h로 둔다(60h 자체는 허용 안 함). */
const CARE_COACH_MONTHLY_CAP_HOURS = 59;

export type VoucherKind = "activity" | "ltc" | "careCoach";

/** 서비스가 소비하는 바우처 — 능력표가 정한다(`voucher` 필드). */
export { voucherKindOfService };

export const VOUCHER_LABEL: Record<VoucherKind, string> = {
  activity: "활동지원",
  ltc: "장기요양",
  careCoach: "돌봄코치",
};

/** 재배치 시 대상 바우처의 대표 서비스(그 바우처로 서비스를 바꿀 때 사용) */
export const VOUCHER_PRIMARY_SERVICE: Record<VoucherKind, string> = {
  activity: "활동지원",
  ltc: "방문요양",
  careCoach: "돌봄코치",
};

export interface VoucherStatus {
  kind: VoucherKind;
  label: string;
  unit: "hours" | "won";
  limit: number;
  used: number;
  remaining: number; // + 남음 / − 초과
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function computeActivityLimit(
  client: Client,
  historySchedules: Schedule[],
  year: number,
  month: number,
  monthHolidayNames: string[],
  holidaySet: Set<string>,
): number | undefined {
  const base = getActivitySupportEffectiveLimit(client, year);
  if (base === undefined) return undefined;
  // 차감 전 복지부를 넘긴다 — 확장형 차감은 calcActiveSupportCarryover가 매달 그 해 값으로 뺀다(현황 ③과 같다).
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

/** 저장된 근무 한 건의 장기요양 금액(원). 요양급여 단가 서비스가 아니면 0. */
export function ltcScheduleAmount(
  schedule: Pick<Schedule, "service" | "date" | "hours">,
  grade: string | undefined,
  unitPrices: UnitPrice[],
  holidaySet: Set<string>,
): number {
  const durationMin = Math.round((schedule.hours ?? 0) * 60);
  return Math.round(
    lookupUnitPrice(schedule.service, grade, durationMin, unitPrices) *
      ltcVisitSurchargeFactor(schedule.service, schedule.date, holidaySet),
  );
}

function computeLtcUsed(
  clientSchedules: Schedule[],
  client: Client,
  monthPrefix: string,
  unitPrices: UnitPrice[],
  holidaySet: Set<string>,
): number {
  return clientSchedules
    .filter((s) => isLtcRateService(s.service) && s.date.startsWith(monthPrefix) && !s.isPublicHolidaySession)
    .reduce((sum, s) => sum + ltcScheduleAmount(s, client.장기요양Grade, unitPrices, holidaySet), 0);
}

/** 돌봄코치 이번 달 사용 시간(실근무) */
function computeCareCoachMonthUsed(clientSchedules: Schedule[], monthPrefix: string): number {
  return clientSchedules
    .filter((s) => s.service === "돌봄코치")
    .reduce((sum, s) => sum + getHoursForMonthPrefix(s, monthPrefix), 0);
}

/**
 * 근무 한 건이 특정 바우처를 소비하는 양(그 바우처 단위).
 *
 * 저장 전 미리보기 계산치다 — 활동지원은 가산까지 바우처를 소비하지만 가산은 서버가
 * 근무자·하루 4시간 공유 캡으로 재배분하므로(allocateTypeADayBonusMinutes) 최종 저장값과
 * 조금 어긋날 수 있다. 바우처 제안(voucherAutoFill)과 패턴 예산(patternBudgetPlan)이 공유한다.
 */
export function costInVoucher(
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

/** 대상자의 3개 바우처 상태 계산 (한도가 설정된 바우처만 포함) */
export function computeVouchers(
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
