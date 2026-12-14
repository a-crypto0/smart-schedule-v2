// src/domain/shared/firestoreQuota.ts
// Firestore 무료 한도의 "하루"와 오늘 읽기량 요약.
//
// 한도의 하루는 한국 날짜가 아니라 **태평양 시간 자정**에 바뀐다(한국 16:00, 서머타임 해제
// 기간에는 17:00). 관리자 홈 카드가 "지금까지 얼마 썼고 언제 풀리는지"를 보여주려면
// 이 경계를 정확히 잡아야 한다 — 한국 자정 기준으로 세면 오후 4시 이후 숫자가 어긋난다.

export const FIRESTORE_FREE_READS_PER_DAY = 50_000;
export const FIRESTORE_FREE_WRITES_PER_DAY = 20_000;
/** 경보선 — `measure:read-budget`과 같은 35,000. */
export const FIRESTORE_READ_WARN_THRESHOLD = 35_000;

const QUOTA_TIME_ZONE = "America/Los_Angeles";
const DISPLAY_TIME_ZONE = "Asia/Seoul";
const HOUR_MS = 3_600_000;

export type ReadQuotaLevel = "ok" | "warn" | "over";

export interface FirestoreUsagePoint {
  /** 집계 구간의 끝(ISO). Cloud Monitoring의 1분 정렬 구간이다. */
  end: string;
  count: number;
}

export interface HourlyUsage {
  /** 구간 시작(ISO). 한도 하루의 시작에서 정확히 n시간째다. */
  start: string;
  count: number;
}

export type FirestoreUsageUnavailableReason =
  | "not-configured"
  | "permission"
  | "api-disabled"
  | "billing-required"
  | "error";

export type FirestoreUsageResponse =
  | {
      status: "ok";
      dayStart: string;
      nextReset: string;
      fetchedAt: string;
      reads: { total: number; metric: string; hourly: HourlyUsage[] };
      writes: { total: number } | null;
    }
  | { status: "unavailable"; reason: FirestoreUsageUnavailableReason };

/**
 * 일괄 패널의 하루 총량(`GET /api/read-usage` — 관리자·사회복지사, 설계 D7-05). 관리자 카드(`/api/admin/read-usage`)의 시간대 묶음·쓰기 수는
 * 싣지 않는다. Cloud Monitoring 숫자라 몇 분 늦다 — 그래서 막지 않고 알리기만 한다.
 */
export type TodayReadsResponse =
  | { status: "ok"; reads: number; fetchedAt: string; nextReset: string }
  | { status: "unavailable" };

interface WallClock {
  hour: number;
  minute: number;
  second: number;
}

function wallClock(date: Date, timeZone: string): WallClock {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const pick = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return { hour: pick("hour"), minute: pick("minute"), second: pick("second") };
}

/**
 * 지금이 속한 한도 하루의 시작 — 가장 최근의 태평양 시간 자정.
 *
 * 벽시계 경과분을 빼면 대개 맞지만, 서머타임이 바뀌는 날은 자정 이후 실제 경과가
 * 벽시계보다 1시간 길거나 짧다. 그래서 후보의 벽시계를 다시 보고 23시면 1시간 뒤로,
 * 1시면 1시간 앞으로 맞춘다.
 */
export function quotaDayStart(now: Date): Date {
  const clock = wallClock(now, QUOTA_TIME_ZONE);
  const elapsedMs = ((clock.hour * 60 + clock.minute) * 60 + clock.second) * 1000 + (now.getTime() % 1000);
  let candidate = new Date(now.getTime() - elapsedMs);
  const check = wallClock(candidate, QUOTA_TIME_ZONE);
  if (check.hour === 23) candidate = new Date(candidate.getTime() + HOUR_MS);
  else if (check.hour !== 0) candidate = new Date(candidate.getTime() - check.hour * HOUR_MS);
  return candidate;
}

/** 한도 하루의 날짜 키 `YYYY-MM-DD`(태평양 날짜) — 읽기 계측 문서 `readMeter/{날짜}`의 id. */
export function quotaDayKey(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: QUOTA_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** 다음 초기화 시각. 하루가 23·25시간인 날도 있어 25시간 뒤의 하루 시작으로 구한다. */
export function nextQuotaReset(now: Date): Date {
  return quotaDayStart(new Date(quotaDayStart(now).getTime() + 25 * HOUR_MS));
}

export function readQuotaLevel(reads: number): ReadQuotaLevel {
  if (reads >= FIRESTORE_FREE_READS_PER_DAY) return "over";
  if (reads >= FIRESTORE_READ_WARN_THRESHOLD) return "warn";
  return "ok";
}

/** 오늘 쓴 읽기 + 이 작업의 예상이 하루 무료 한도를 넘을 것 같은지(설계 D7-05). 예상이 0이면(보낼 것 없음) 알리지 않는다. */
export function bulkReadsMayExceedQuota(todayReads: number, estimatedReads: number): boolean {
  return estimatedReads > 0 && todayReads + estimatedReads > FIRESTORE_FREE_READS_PER_DAY;
}

/**
 * 1분 단위 점을 한도 하루 시작 기준 1시간 묶음으로 접는다.
 * 지금까지 지난 시간만큼 칸을 만들고(읽기 0인 시간도 칸으로 남긴다), 범위 밖 점은 버린다.
 */
export function bucketUsageByHour(points: FirestoreUsagePoint[], dayStart: Date, now: Date): HourlyUsage[] {
  const startMs = dayStart.getTime();
  const elapsedMs = Math.max(0, now.getTime() - startMs);
  const bucketCount = Math.max(1, Math.ceil(elapsedMs / HOUR_MS));
  const counts = new Array<number>(bucketCount).fill(0);
  for (const point of points) {
    // 구간 끝이 정각에 걸리면 앞 시간의 몫이다 — 끝에서 1ms를 빼서 시작 쪽 칸에 넣는다.
    const index = Math.floor((Date.parse(point.end) - 1 - startMs) / HOUR_MS);
    if (index >= 0 && index < bucketCount && Number.isFinite(point.count)) counts[index] += point.count;
  }
  return counts.map((count, index) => ({ start: new Date(startMs + index * HOUR_MS).toISOString(), count }));
}

export function sumUsage(points: FirestoreUsagePoint[]): number {
  return points.reduce((total, point) => total + (Number.isFinite(point.count) ? point.count : 0), 0);
}

/** 한국 시간 "H시" 표기. 한도 하루의 시작(16시 또는 17시)부터 칸이 이어진다. */
export function formatKoreanHour(iso: string): string {
  return `${wallClock(new Date(iso), DISPLAY_TIME_ZONE).hour}시`;
}

/** 한국 시간 "H:MM" 표기. */
export function formatKoreanTime(iso: string): string {
  const clock = wallClock(new Date(iso), DISPLAY_TIME_ZONE);
  return `${clock.hour}:${String(clock.minute).padStart(2, "0")}`;
}
