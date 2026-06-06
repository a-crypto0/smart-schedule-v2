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

export function getDateBucket<T>(buckets: Map<string, T[]>, date: string): T[] {
  return buckets.get(date) ?? [];
}
