// src/domain/client/activityLimit.ts
// 활동지원 유효 월 한도의 정본 — 현황 표(clientMonthSummary ①③④⑤)와 바우처 상태(voucherUsage)가 함께 쓴다(A2-010).
//
//   ① 확장형 차감(복지부 몫에서만, 그 해 값) → ③ 복지부 이월 → ④ 서울시 명절 추가 → ⑤ 유효 한도 = ① + ③ + ④
// 예전에는 두 소비처가 같은 식을 따로 적어, 한쪽만 고쳐지면 현황 표와 바우처 조정의 배정이 갈라질 수 있었다.
// 이월은 carryover가, 차감·명절 추가 값은 clientLimits가 정한다 — 여기서는 조합 순서만 정한다
// (clientLimits ↔ carryover 순환을 피해 별도 파일).
import { calcActiveSupportCarryover } from "@/domain/client/carryover";
import {
  getActivitySupportEffectiveLimit,
  getDayActivityExtendedDeduction,
  getSeoulHolidayExtraHours,
} from "@/domain/client/clientLimits";
import type { Client, Schedule } from "@/types";

interface ActivityLimitParts {
  /** ① 활동지원 월 한도 − 그 해 확장형 차감(0 미만이면 0). 한도 미설정이면 undefined */
  limitHours: number | undefined;
  /** ① 복지부에서 실제로 뺀 확장형 시간 */
  extendedDeduction: number;
  /** 복지부 월 배정 입력값(확장형 차감 전) — 이월은 이 값에서 그 해 차감을 뺀 배정으로 쌓인다 */
  welfareBase: number;
  /** ③ 복지부 이월 — 지난 달 사용량을 받지 않는 역할(historicalUnavailable)은 0 */
  carryoverHours: number;
  /** ④ 서울시 명절 추가 — 명절 달에만(이월 없음) */
  holidayBonusHours: number;
  /** ⑤ 유효 한도 = ① + ③ + ④. 한도 미설정이면 undefined */
  effectiveLimitHours: number | undefined;
}

interface ActivityLimitInput {
  year: number;
  month: number;
  /** 연초~전월 근무 — 이월 계산용 */
  historicalSchedules: Schedule[];
  holidaySet: Set<string>;
  /** 이번 달이 설날·추석 달인지(`isMyeongjeolMonth`) */
  isHolidaySeasonMonth: boolean;
  /** 지난 달 사용량을 받지 않는 역할 — 빈 이력으로 이월을 계산하면 부풀므로 이월을 0으로 둔다 */
  historicalUnavailable?: boolean;
}

/** 활동지원 유효 월 한도와 그 구성(현황 표가 그대로 보여 준다). */
export function computeActivityLimitParts(client: Client, input: ActivityLimitInput): ActivityLimitParts {
  const { year, month, historicalSchedules, holidaySet, isHolidaySeasonMonth, historicalUnavailable = false } = input;
  const limitHours = getActivitySupportEffectiveLimit(client, year);
  const extendedDeduction = limitHours === undefined ? 0 : getDayActivityExtendedDeduction(client, year);
  // 차감 전 복지부를 넘긴다 — 매달의 확장형 차감은 calcActiveSupportCarryover가 그 해 값으로 뺀다.
  const welfareBase = client.activitySupportVoucher?.national ?? 0;
  const carryoverHours = welfareBase > 0 && !historicalUnavailable
    ? calcActiveSupportCarryover(client.id, welfareBase, client, historicalSchedules, year, month, holidaySet)
    : 0;
  const holidayBonusHours = isHolidaySeasonMonth ? getSeoulHolidayExtraHours(client) : 0;
  return {
    limitHours,
    extendedDeduction,
    welfareBase,
    carryoverHours,
    holidayBonusHours,
    effectiveLimitHours: limitHours === undefined ? undefined : limitHours + carryoverHours + holidayBonusHours,
  };
}
