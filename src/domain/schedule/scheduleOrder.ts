// src/domain/schedule/scheduleOrder.ts
// 근무 목록의 기본 순서 — 날짜, 같은 날이면 시작 시각. 같은 시각끼리는 들어온 순서를 지킨다(안정 정렬).
// 서비스 여러 곳(실시간 구독·일회성 조회·본인 달력)이 같은 순서로 그리게 한 곳에 둔다(A4-019).

export function sortSchedules<T extends { date: string; startTime: string }>(schedules: readonly T[]): T[] {
  return [...schedules].sort((a, b) => {
    const byDate = a.date.localeCompare(b.date);
    return byDate !== 0 ? byDate : a.startTime.localeCompare(b.startTime);
  });
}
