// src/domain/client/carryover.ts
// 바우처 이월 및 연간 통계 계산

import { getWelfareAllocationAfterExtended } from "@/domain/client/clientLimits";
import { getBonusHoursForMonthPrefix, getHoursForMonthPrefix, getHoursForYearPrefix } from "@/domain/schedule/monthlyAttribution";
import type { Schedule, Client } from "@/types";

/**
 * 활동지원(복지부)만 이월 가능. 단 **이월은 같은 달력연도(1~12월) 안에서만** 일어난다.
 * targetMonth에 이월되는 시간을 반환.
 * - `monthlyBase`는 복지부 월 배정(확장형 차감 **전**)이다. 주간활동 확장형 대상자는 여기서 그 해의
 *   차감 시간을 빼고 누적한다(`getWelfareAllocationAfterExtended`, A2-002) — 호출부가 빼먹어도
 *   이월이 부풀지 않게 이 함수가 직접 뺀다.
 * - targetMonth가 **시작 연도의** 시작월이면 client.활동지원InitialCarryover 사용
 *   (`활동지원CarryoverStartYear` 미설정인 레거시 문서는 종전대로 매년 시드)
 * - 이후 월부터는 전월 잔여 자동 계산
 * - 잔여 < 0.5h → 0으로 처리
 * - **연도 이월 금지**: 12월 잔여가 다음 해 1월로 넘어가지 않는다. 이월 시작월
 *   (활동지원CarryoverStartMonth)이 1월이 아니어서 사이클이 전년도에서 시작되면,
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
  const startMonth = client.활동지원CarryoverStartMonth ?? 1; // 미설정 시 1월
  const startYear = client.활동지원CarryoverStartYear;
  const initial = client.활동지원InitialCarryover ?? 0;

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
      .filter((s) => s.clientId === clientId && s.service === "활동지원")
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

/**
 * 돌봄코치 연간 통계
 * annualLimit: 연간 한도 — 이 함수에는 기본값이 없다. 미설정 대상자는 저장 검사(근무 창·끌기)만
 *   `DEFAULT_CARE_COACH_ANNUAL_LIMIT_HOURS`(240h)를 넘기고, 현황·바우처 채우기는 이 함수를 부르지 않는다.
 * 월 한도 초과 가능, 연간 한도는 하드 리밋
 */
export function calcCareCoachAnnualStats(
  clientId: string,
  annualLimit: number,
  historicalSchedules: Schedule[],
  currentMonthSchedules: Schedule[],
  currentYear: number,
): { usedSoFar: number; remainingAnnual: number } {
  // 전달받은 기록에는 전년도 12/31 야간 근무가 포함될 수 있다. 시작일로 먼저
  // 잘라내면 1/1 이후 구간이 사라지므로, 각 근무의 연도 귀속 시간을 직접 계산한다.
  const prefix = `${currentYear}-`;
  const allYearSchedules = [
    ...historicalSchedules,
    ...currentMonthSchedules,
  ];

  // 연말 익일 근무(12/31→1/1)는 자정 기준으로 나눠 당해 연도 귀속분만 합산한다.
  const usedSoFar = allYearSchedules
    .filter((s) => s.clientId === clientId && s.service === "돌봄코치")
    .reduce((sum, s) => sum + getHoursForYearPrefix(s, prefix), 0);

  const remainingAnnual = Math.max(0, annualLimit - usedSoFar);

  return { usedSoFar, remainingAnnual };
}
