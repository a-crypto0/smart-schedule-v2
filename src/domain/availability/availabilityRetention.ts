// src/domain/availability/availabilityRetention.ts — 근무 불가 월 문서의 보존 기간(설계 D8-06 · 실행 목록 E59 ①)
// 사유는 개인 사정이라 짧게 두되, 다음 해 같은 달 근무표를 짤 때까지는 남긴다(사용자 결정 2026-12-07).
// 상시 가능 시간(`workerAvailability/weekly`)은 달이 없어 그대로 둔다.

/** 보존 기간(년). */
export const AVAILABILITY_RETENTION_YEARS = 1;

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/**
 * `workerAvailability/{YYYY-MM}`의 `expireAt` — 그 달 마지막 날의 1년 뒤가 끝나는 때(한국 시각으로 그다음 날 0시).
 * 2026-03 → 2027-04-01 00:00(한국). Firestore TTL은 이 시각이 지난 뒤(대개 하루 안에) 문서를 통째로 지운다.
 * `monthKey`는 호출부가 `AVAILABILITY_MONTH_KEY_PATTERN`으로 이미 검사한 값이다.
 */
export function availabilityMonthExpireAt(monthKey: string): Date {
  const year = Number(monthKey.slice(0, 4));
  const month = Number(monthKey.slice(5, 7));
  // Date.UTC의 달은 0부터라 1부터 센 `month`를 그대로 넘기면 그다음 달 1일이다.
  return new Date(Date.UTC(year + AVAILABILITY_RETENTION_YEARS, month, 1) - KST_OFFSET_MS);
}

/** 보존 기간이 지난 달인가 — 지난 달은 적지 않고(400 `availability-month-expired`), 화면은 '지웠습니다'를 보인다. */
export function isAvailabilityMonthExpired(monthKey: string, now: Date): boolean {
  return now.getTime() >= availabilityMonthExpireAt(monthKey).getTime();
}
