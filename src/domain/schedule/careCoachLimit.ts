// src/domain/schedule/careCoachLimit.ts
// 돌봄코치 연간 한도의 정본 — 기본값·귀속 연도·연간 누계·저장 판정을 한 곳에 둔다(B1-006).
//
// 서버 저장 판정(`scheduleWriteCheck`)·근무 창·끌기 복사·지난달 복사·패턴 적용·자동 배치(AI 조정 포함)가 같은 판정
// (`careCoachAnnualOverflowInYear`·`findCareCoachAnnualOverflow`)을, 현황 ⑦·바우처 상태가 같은 누계(`calcCareCoachUsedHoursForYear`)를 쓴다.
// 예전에는 240이 리터럴로 여섯 곳에 흩어져 있었고(A2-024) 판정이 네 가지 변형이었다 — 근무 창·끌기는
// 연말 야간 근무를 통째로 시작 연도에, 지난달 복사는 시작일 연도로만 세어 사전 검사와 서버 판정이 갈라졌다.
// 용어 설명(`constants/glossary`의 연간풀)도 같은 숫자를 말해야 한다 — 테스트가 맞춰 본다.
//
// 누계는 자정 분할 월 귀속(`monthlyAttribution`)에 기대므로 schedule 층에 둔다(service 층은 schedule을 볼 수 없다).
import { getHoursForYearPrefix } from "@/domain/schedule/monthlyAttribution";
import { shiftDate } from "@/domain/shared/dateHelpers";
import type { Schedule } from "@/types";
import { hasAnnualLimit } from "@/domain/service/serviceRegistry";

/** 돌봄코치 연간 한도 기본값(시간) — 대상자에 연간 풀(`careCoachAnnualLimit`)을 넣지 않았을 때 쓴다. */
export const DEFAULT_CARE_COACH_ANNUAL_LIMIT_HOURS = 240;

type CareCoachAnnualSchedule = Pick<
  Schedule,
  "clientId" | "service" | "date" | "startTime" | "endTime" | "isOvernightEnd" | "hours"
>;

/**
 * 화면 사전 검사가 쓰는 연간 한도 — 미설정이면 기본값. 대상자 문서의 값은 서버가 형식까지 검사한다
 * (`resolveCareCoachAnnualLimit`). 대상자를 모르면(목록 밖) 기본값이다.
 */
export function careCoachAnnualLimitOf(client: { careCoachAnnualLimit?: number } | undefined): number {
  return client?.careCoachAnnualLimit ?? DEFAULT_CARE_COACH_ANNUAL_LIMIT_HOURS;
}

/**
 * 서버 저장 판정의 연간 한도 — 미설정이면 기본값. 숫자가 아니거나 음수면 null이다 — 저장 판정(`scheduleWriteCheck`)이
 * 한도를 건너뛰지 않고 `invalid-client-limit`으로 거부한다.
 */
export function resolveCareCoachAnnualLimit(client: { careCoachAnnualLimit?: unknown }): number | null {
  const limit = client.careCoachAnnualLimit;
  if (limit === undefined) return DEFAULT_CARE_COACH_ANNUAL_LIMIT_HOURS;
  if (typeof limit !== "number" || !Number.isFinite(limit) || limit < 0) return null;
  return limit;
}

/** 근무가 연간 한도를 나눠 쓰는 해 — 연말 야간 근무(12/31 → 1/1)는 두 해에 걸친다. */
export function scheduleAttributedYears(
  schedule: Pick<Schedule, "date" | "isOvernightEnd">,
): string[] {
  const years = new Set([schedule.date.slice(0, 4)]);
  if (schedule.isOvernightEnd) years.add(shiftDate(schedule.date, 1).slice(0, 4));
  return [...years];
}

/**
 * 대상자의 그 해 돌봄코치 실근무 누계 — 자정을 넘는 연말 근무는 자정 기준으로 나눠 그 해 귀속분만 더한다.
 * 풀에는 전년 12/31 근무가 들어 있어도 된다(1/1 이후 구간이 그 해 몫이다).
 */
export function calcCareCoachUsedHoursForYear(
  clientId: string,
  year: string,
  schedules: readonly CareCoachAnnualSchedule[],
): number {
  const yearPrefix = `${year}-`;
  return schedules
    .filter((schedule) => schedule.clientId === clientId && hasAnnualLimit(schedule.service))
    .reduce((sum, schedule) => sum + getHoursForYearPrefix(schedule, yearPrefix), 0);
}

/**
 * 돌봄코치 연간 통계(현황 ⑦·바우처 상태).
 * annualLimit: 연간 한도 — 이 함수에는 기본값이 없다. 현황·바우처 상태는 한도를 설정한 대상자만 부른다.
 * 월 한도 초과 가능, 연간 한도는 하드 리밋.
 * 기록에는 전년도 12/31 야간 근무가 들어 있을 수 있다 — 시작일로 먼저 잘라내지 않고 근무마다 그 해 귀속 시간을 센다.
 * `remainingAnnual`은 0에서 멈추지 않는다 — 음수가 그 해 초과분이다(현황 ⑦의 '(초과 …h)', E39 ①).
 */
export function calcCareCoachAnnualStats(
  clientId: string,
  annualLimit: number,
  historicalSchedules: Schedule[],
  currentMonthSchedules: Schedule[],
  currentYear: number,
): { usedSoFar: number; remainingAnnual: number } {
  const usedSoFar = calcCareCoachUsedHoursForYear(
    clientId,
    String(currentYear),
    [...historicalSchedules, ...currentMonthSchedules],
  );
  return { usedSoFar, remainingAnnual: annualLimit - usedSoFar };
}

export interface CareCoachAnnualOverflow {
  /** 넘는 해("YYYY") */
  year: string;
  /** 그 해의 기존 누계(후보 제외) */
  usedHours: number;
  /** 후보 근무의 그 해 귀속분 */
  addedHours: number;
  /** 그 해 남은 시간(0 미만이면 0) */
  remainingHours: number;
}

/**
 * 후보 근무를 더하면 그 해(`year`) 연간 한도를 넘는가 — 넘지 않으면 null.
 * "그 해 누계 + 후보의 그 해 귀속분 > 한도". 서버는 해마다 따로 읽은 풀로 이것을 부른다.
 */
export function careCoachAnnualOverflowInYear(
  candidate: CareCoachAnnualSchedule,
  year: string,
  pool: readonly CareCoachAnnualSchedule[],
  annualLimit: number,
): CareCoachAnnualOverflow | null {
  const usedHours = calcCareCoachUsedHoursForYear(candidate.clientId, year, pool);
  const addedHours = calcCareCoachUsedHoursForYear(candidate.clientId, year, [candidate]);
  if (usedHours + addedHours <= annualLimit) return null;
  return { year, usedHours, addedHours, remainingHours: Math.max(0, annualLimit - usedHours) };
}

/**
 * 후보 근무를 더하면 연간 한도를 넘는 첫 해 — 넘지 않으면 null. **서버 저장 판정과 같은 식**이다:
 * 후보가 걸치는 해(`scheduleAttributedYears`)마다 `careCoachAnnualOverflowInYear`를 본다.
 * 풀에서 후보 자신(수정 중인 근무)은 호출부가 뺀다.
 */
export function findCareCoachAnnualOverflow(
  candidate: CareCoachAnnualSchedule,
  pool: CareCoachAnnualSchedule[],
  annualLimit: number,
): CareCoachAnnualOverflow | null {
  for (const year of scheduleAttributedYears(candidate)) {
    const overflow = careCoachAnnualOverflowInYear(candidate, year, pool, annualLimit);
    if (overflow) return overflow;
  }
  return null;
}
