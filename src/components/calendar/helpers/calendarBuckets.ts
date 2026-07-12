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

// 빈 날짜마다 새 []를 만들면 React.memo 얕은 비교가 매번 실패하므로 단일 인스턴스를 공유한다.
// 호출부는 읽기 전용으로만 사용한다(mutate 금지).
const EMPTY_BUCKET: never[] = [];

export function getDateBucket<T>(buckets: Map<string, T[]>, date: string): T[] {
  return buckets.get(date) ?? EMPTY_BUCKET;
}
