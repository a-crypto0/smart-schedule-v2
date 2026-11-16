// src/domain/schedule/sessionLength.ts
// "이 대상자에게 근무 한 건을 만든다면 몇 분짜리인가" — 잔여 바우처를 채울 때 필요한 값.
//
// 이용 가능 시간대가 "월 09:00~18:00"이라고 9시간짜리 근무를 만들 수는 없다. 길이를
// 어디선가 정해야 하는데, 사람에게 또 물어보는 대신 **이미 있는 데이터에서 유추**한다.
//
// 우선순위: 활성 패턴 → 과거 근무 이력 → 대상자 문서의 defaultSessionHours → 모름.
// 앞의 둘이 있으면 그게 그 대상자의 실제 이용 습관이라 가장 정확하다. 직접 입력값은
// **패턴도 이력도 없는 신규 대상자**를 위한 마지막 수단이다 — 이 경우가 정확히 지금까지
// 자동 채우기가 한 건도 못 만들던 구멍이었다.
//
// 평균이 아니라 **중앙값**을 쓴다. 한 번의 긴 외출(8시간)이 평균을 끌어올려 이후 제안이
// 전부 길어지는 것을 막는다.

import { splitAtMidnight } from "@/domain/schedule/timeMath";
import { isScheduleLearningSource } from "@/domain/schedule/scheduleValidation";
import type { Client, Pattern, Schedule } from "@/types";

/** 유추에 쓸 최소 표본 수. 1이라 한 건만 있어도 그 값을 쓴다 — 1건짜리 우연을 걸러 내는 값이 아니라,
 *  0건일 때 다음 단계(패턴 → 이력 → 직접 입력값)로 넘어가는 경계다. */
const MIN_SAMPLES = 1;

function durationMinutes(
  item: { date: string; startTime: string; endTime: string; isOvernightEnd?: boolean },
): number {
  return splitAtMidnight(item.date, item.startTime, item.endTime, item.isOvernightEnd ?? false)
    .reduce((sum, segment) => sum + segment.rawMinutes, 0);
}

/** 홀수면 가운데, 짝수면 가운데 둘의 평균(분 단위 반올림). */
export function medianMinutes(values: number[]): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/**
 * 대상자의 1회 이용시간(분). 정할 근거가 하나도 없으면 undefined —
 * 호출부(자동 배치)는 그 대상자를 건너뛰고 "1회 이용시간 미상"을 이유로 남겨야 한다.
 * 조용히 기본값을 끼워 넣으면 엉뚱한 길이의 근무가 대량으로 생긴다.
 */
export function inferSessionMinutes(
  clientId: string,
  patterns: Pattern[],
  history: Schedule[],
  client: Pick<Client, "defaultSessionHours"> | undefined,
): number | undefined {
  // ① 활성 패턴 — 패턴에는 날짜가 없어 자정 넘김 계산에 임의의 날짜를 쓴다(길이만 필요).
  const patternMinutes = patterns
    .filter((pattern) => pattern.clientId === clientId && pattern.isActive)
    .map((pattern) => durationMinutes({
      date: "2000-01-01",
      startTime: pattern.startTime,
      endTime: pattern.endTime,
      isOvernightEnd: pattern.isOvernightEnd,
    }))
    .filter((minutes) => minutes > 0);
  if (patternMinutes.length >= MIN_SAMPLES) return medianMinutes(patternMinutes);

  // ② 과거 이력 — 공휴일 자동 카운트(시니어)는 근무가 아니라 제외한다.
  const historyMinutes = history
    .filter((schedule) => schedule.clientId === clientId && isScheduleLearningSource(schedule))
    .map(durationMinutes)
    .filter((minutes) => minutes > 0);
  if (historyMinutes.length >= MIN_SAMPLES) return medianMinutes(historyMinutes);

  // ③ 직접 입력값
  const hours = client?.defaultSessionHours;
  if (typeof hours === "number" && Number.isFinite(hours) && hours > 0) {
    return Math.round(hours * 60);
  }

  return undefined;
}
