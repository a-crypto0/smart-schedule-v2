// src/domain/client/carryover.ts
// 활동지원(복지부) 바우처 이월 계산. 돌봄코치 연간 통계는 `domain/schedule/careCoachLimit.ts`가 맡는다.

import { DEFAULT_CARRYOVER_START_MONTH, getWelfareAllocationAfterExtended } from "@/domain/client/clientLimits";
import { getBonusHoursForMonthPrefix, getHoursForMonthPrefix } from "@/domain/schedule/monthlyAttribution";
import type { Schedule, Client } from "@/types";
import { isActivityVoucherService } from "@/domain/service/serviceRegistry";

type CarryoverSeedFields = Pick<Client, "activitySupportCarryoverStartMonth" | "activitySupportCarryoverStartYear" | "activitySupportInitialCarryover">;

/**
 * 기준 연도(`activitySupportCarryoverStartYear`) 없는 옛 대상자 중 **이월 값이 실제로 달라지는** 사람인가 — 시작값이 0이 아니거나
 * 시작월이 1월이 아니면, 기준 연도가 있는 대상자와 달리 해마다 시작월에 다시 시드된다(아래 `calcActiveSupportCarryover`).
 * 유지한다(B2 §4): 이 분기를 지우면 그 대상자의 이월 시간이 바뀐다. 운영에 몇 명인지는 `npm run check:legacy -- --detail`이 센다.
 */
export function reseedsCarryoverEveryYear(client: CarryoverSeedFields): boolean {
  if (client.activitySupportCarryoverStartYear !== undefined) return false;
  const startMonth = client.activitySupportCarryoverStartMonth ?? DEFAULT_CARRYOVER_START_MONTH;
  return (client.activitySupportInitialCarryover ?? 0) !== 0 || startMonth !== DEFAULT_CARRYOVER_START_MONTH;
}

/**
 * 활동지원(복지부)만 이월 가능. 단 **이월은 같은 달력연도(1~12월) 안에서만** 일어난다.
 * targetMonth에 이월되는 시간을 반환.
 * - `monthlyBase`는 복지부 월 배정(확장형 차감 **전**)이다. 주간활동 확장형 대상자는 여기서 그 해의
 *   차감 시간을 빼고 누적한다(`getWelfareAllocationAfterExtended`, A2-002) — 호출부가 빼먹어도
 *   이월이 부풀지 않게 이 함수가 직접 뺀다.
 * - targetMonth가 **시작 연도의** 시작월이면 client.activitySupportInitialCarryover 사용
 *   (`activitySupportCarryoverStartYear` 미설정인 레거시 문서는 종전대로 매년 시드)
 * - 이후 월부터는 전월 잔여 자동 계산
 * - 잔여 < 0.5h → 0으로 처리
 * - **연도 이월 금지**: 12월 잔여가 다음 해 1월로 넘어가지 않는다. 이월 시작월
 *   (activitySupportCarryoverStartMonth)이 1월이 아니어서 사이클이 전년도에서 시작되면,
 *   전년도 누적을 가져오지 않고 당해 1월(잔여 0)부터 새로 누적한다. 시작월/시작값
 *   설정은 그 설정이 속한 해 안에서만 시드로 적용된다.
 */
export function calcActiveSupportCarryover(
  clientId: string,
  monthlyBase: number,
  client: Client,
  historicalSchedules: Schedule[],
  targetYear: number,
  targetMonth: number,
  holidaySet: Set<string> = new Set<string>(),
): number {
  const startMonth = client.activitySupportCarryoverStartMonth ?? DEFAULT_CARRYOVER_START_MONTH;
  const startYear = client.activitySupportCarryoverStartYear;
  const initial = client.activitySupportInitialCarryover ?? 0;

  // 시작월이면 초기값 사용 (해당 연도 사이클 시작점).
  // ⚠️ **초기값은 설정한 그 해에만** 시드다. 이월은 해마다 독립된 사이클이므로(연도 이월 금지),
  //    다음 해부터는 그 해에 실제로 쌓인 잔여를 써야 한다. 연도를 보지 않으면 시작월마다
  //    영원히 같은 값으로 리셋돼 실제 누적이 무시된다.
  //    기준 연도가 없는 레거시 문서는 종전대로 매년 시드한다 — 조용히 0으로 만들면
  //    아무도 모르게 이월이 줄어든다. 편집 화면이 "기준 연도 미설정"을 경고해 사람이 채운다.
  if (targetMonth === startMonth && (startYear === undefined || targetYear === startYear)) {
    return initial;
  }

  // 시작값은 설정한 연도(또는 연도 미설정 레거시)에만 적용한다.
  // 다른 해에는 1월 잔여 0에서 시작해 대상월 직전까지 전부 누적해야 한다.
  const seedThisYear = startYear === undefined || targetYear === startYear;
  const useInitial = seedThisYear && targetMonth > startMonth;
  // 매달의 배정 = 복지부 − 그 달 해의 확장형 차감. 연도 이월 금지라 아래에서 누적하는 달은 모두
  // targetYear에 속하므로 targetYear 값 하나로 충분하다(해가 바뀌면 1월 잔여 0에서 그 해 값으로 다시 쌓인다).
  const monthlyAllocation = getWelfareAllocationAfterExtended(client, monthlyBase, targetYear);
  let balance = useInitial ? initial : 0;
  for (let m = useInitial ? startMonth : 1; m < targetMonth; m += 1) {
    const prefix = `${targetYear}-${String(m).padStart(2, "0")}-`;
    // 월말 익일 근무는 자정(00시) 기준으로 나눠 각 월에 귀속시킨다 — 월 한도 정합.
    // (getHoursForMonthPrefix가 시작일 달/다음 달 귀속분을 함께 처리하므로
    //  date prefix 사전 필터 없이 전 기간에서 해당 월 귀속분을 합산한다.)
    // 사용 = 실근무(월 귀속) + 가산수당(자정 전·후 실제 발생 비중으로 월 귀속).
    // 현황(사용/잔여)과 동일하게 바우처를 소진한다 → 잔여가 그대로 이월된다.
    const used = historicalSchedules
      .filter((s) => s.clientId === clientId && isActivityVoucherService(s.service))
      .reduce(
        (sum, s) =>
          sum + getHoursForMonthPrefix(s, prefix) + getBonusHoursForMonthPrefix(s, prefix, holidaySet),
        0,
      );

    const remainder = balance + monthlyAllocation - used;
    balance = remainder >= 0.5 ? remainder : 0;

  }
  return balance;
}
