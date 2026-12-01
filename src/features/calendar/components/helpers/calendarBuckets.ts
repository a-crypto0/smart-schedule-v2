// src/features/calendar/components/helpers/calendarBuckets.ts
export function bucketItemsByDate<T extends { date: string }>(
  items: T[],
  compare?: (a: T, b: T) => number,
): Map<string, T[]> {
  const buckets = new Map<string, T[]>();
  items.forEach((item) => {
    const bucket = buckets.get(item.date);
    if (bucket) {
      bucket.push(item);
    } else {
      buckets.set(item.date, [item]);
    }
  });
  if (compare) {
    buckets.forEach((bucket) => bucket.sort(compare));
  }
  return buckets;
}

function nextDay(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(year, month - 1, day + 1);
  return [
    value.getFullYear(),
    String(value.getMonth() + 1).padStart(2, "0"),
    String(value.getDate()).padStart(2, "0"),
  ].join("-");
}

/**
 * 월말 익일 종료 근무를 다음 달 1일 버킷에도 같은 객체로 노출한다.
 * 문서나 근무 건을 복제하지 않으며, 셀은 item.date와 표시 날짜가 다른 카드를
 * 읽기 전용 익일 연속 카드로 처리한다.
 */
export function bucketSchedulesByCalendarDate<
  T extends { date: string; startTime: string; endTime: string; isOvernightEnd?: boolean },
>(
  items: T[],
  compare?: (a: T, b: T) => number,
): Map<string, T[]> {
  const buckets = bucketItemsByDate(items);
  for (const item of items) {
    if (!item.isOvernightEnd || item.endTime === "00:00") continue;
    const continuationDate = nextDay(item.date);
    if (continuationDate.slice(0, 7) === item.date.slice(0, 7)) continue;
    const bucket = buckets.get(continuationDate);
    if (bucket) bucket.push(item);
    else buckets.set(continuationDate, [item]);
  }
  if (compare) buckets.forEach((bucket) => bucket.sort(compare));
  return buckets;
}

// 빈 날짜마다 새 []를 만들면 React.memo 얕은 비교가 매번 실패하므로 단일 인스턴스를 공유한다.
// 호출부는 읽기 전용으로만 사용한다(mutate 금지).
const EMPTY_BUCKET: never[] = [];

export function getDateBucket<T>(buckets: Map<string, T[]>, date: string): T[] {
  return buckets.get(date) ?? EMPTY_BUCKET;
}
