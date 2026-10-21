// src/server/monitoring/firestoreUsage.ts
// "오늘 읽기량" 카드(관리 › 시스템 › 데이터 `/settings/data`)의 데이터 — Cloud Monitoring에서 Firestore 읽기·쓰기 수를 받는다.
//
// Firestore를 읽어서 세지 않는다(세는 것 자체가 읽기다). Firebase 콘솔 사용량 탭과 같은 출처인
// Cloud Monitoring 지표를 Admin SDK 서비스 계정 토큰으로 조회하므로 Firestore 한도를 쓰지 않는다.
// 서비스 계정에 **Monitoring 뷰어** 역할이 있어야 하고, 없으면 카드가 설정 안내를 띄운다.
import {
  bucketUsageByHour,
  nextQuotaReset,
  quotaDayStart,
  sumUsage,
  type FirestoreUsagePoint,
  type FirestoreUsageResponse,
  type FirestoreUsageUnavailableReason,
} from "@/domain/shared/firestoreQuota";

const MONITORING_API = "https://monitoring.googleapis.com/v3";
/**
 * 지표 이름 후보. 앞의 것이 현행 문서의 이름이고 뒤의 것은 예전 이름이다.
 * 프로젝트에 따라 한쪽만 데이터가 있을 수 있어 **처음으로 시계열이 있는 하나만** 쓴다(합치지 않는다).
 */
export const READ_METRICS = [
  "firestore.googleapis.com/document/read_ops_count",
  "firestore.googleapis.com/document/read_count",
];
export const WRITE_METRICS = [
  "firestore.googleapis.com/document/write_ops_count",
  "firestore.googleapis.com/document/write_count",
];
/** 같은 하루 안에서 관리자 여럿이 열거나 새로고침해도 Monitoring 호출은 1분에 한 번이다. */
const CACHE_TTL_MS = 60_000;
const MINUTE_MS = 60_000;

export class MonitoringUnavailableError extends Error {
  constructor(readonly reason: FirestoreUsageUnavailableReason) {
    super(`monitoring-${reason}`);
  }
}

export interface FirestoreUsageDeps {
  fetch: typeof fetch;
  getAccessToken: () => Promise<string | null>;
  getProjectId: () => string | null;
}

interface MetricSeries {
  points?: Array<{ interval?: { endTime?: string }; value?: { int64Value?: string | number; doubleValue?: number } }>;
}

/** 거부 응답을 카드가 안내할 수 있는 사유로 바꾼다. 제공자 오류 원문은 밖으로 내보내지 않는다. */
export function classifyMonitoringFailure(status: number, body: unknown): FirestoreUsageUnavailableReason {
  if (status !== 401 && status !== 403) return "error";
  const error = (body as { error?: { message?: unknown; details?: Array<{ reason?: unknown }> } } | null)?.error;
  const reasons = (error?.details ?? []).map((detail) => String(detail?.reason ?? ""));
  const message = typeof error?.message === "string" ? error.message : "";
  if (reasons.includes("BILLING_DISABLED") || /billing/i.test(message)) return "billing-required";
  if (reasons.includes("SERVICE_DISABLED") || /has not been used|is disabled/i.test(message)) return "api-disabled";
  return "permission";
}

/**
 * 한 지표의 1분 정렬 합계 점을 받는다. 시계열을 모두 더해(REDUCE_SUM) 한 줄로 만든다.
 * 이 지표가 없으면(400·404) `found: false`로 다음 후보를 보게 한다.
 */
export async function listMetricPoints(
  deps: Pick<FirestoreUsageDeps, "fetch">,
  token: string,
  projectId: string,
  metricType: string,
  start: Date,
  end: Date,
): Promise<{ found: boolean; points: FirestoreUsagePoint[] }> {
  const points: FirestoreUsagePoint[] = [];
  let seriesCount = 0;
  let pageToken = "";
  do {
    const params = new URLSearchParams({
      filter: `metric.type = "${metricType}"`,
      "interval.startTime": start.toISOString(),
      "interval.endTime": end.toISOString(),
      "aggregation.alignmentPeriod": "60s",
      "aggregation.perSeriesAligner": "ALIGN_SUM",
      "aggregation.crossSeriesReducer": "REDUCE_SUM",
      view: "FULL",
    });
    if (pageToken) params.set("pageToken", pageToken);
    const response = await deps.fetch(
      `${MONITORING_API}/projects/${encodeURIComponent(projectId)}/timeSeries?${params.toString()}`,
      { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" },
    );
    if (response.status === 400 || response.status === 404) return { found: false, points: [] };
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new MonitoringUnavailableError(classifyMonitoringFailure(response.status, body));

    const series = (body?.timeSeries ?? []) as MetricSeries[];
    seriesCount += series.length;
    for (const entry of series) {
      for (const point of entry.points ?? []) {
        const endTime = point.interval?.endTime;
        const count = Number(point.value?.int64Value ?? point.value?.doubleValue ?? 0);
        if (endTime) points.push({ end: endTime, count });
      }
    }
    pageToken = typeof body?.nextPageToken === "string" ? body.nextPageToken : "";
  } while (pageToken);
  return { found: seriesCount > 0, points };
}

/** 후보 지표를 순서대로 보고 시계열이 있는 첫 지표를 쓴다. 모두 비었으면 0건(초기화 직후). */
async function readFirstAvailableMetric(
  deps: FirestoreUsageDeps,
  token: string,
  projectId: string,
  candidates: string[],
  start: Date,
  end: Date,
): Promise<{ metric: string; points: FirestoreUsagePoint[] } | null> {
  for (const metric of candidates) {
    const result = await listMetricPoints(deps, token, projectId, metric, start, end);
    if (result.found) return { metric, points: result.points };
  }
  return null;
}

/** 실패를 던지지 않고 항상 응답 모양으로 돌려준다 — 카드가 사유별 안내를 띄울 수 있게. */
export async function computeFirestoreUsage(deps: FirestoreUsageDeps, now: Date): Promise<FirestoreUsageResponse> {
  const dayStart = quotaDayStart(now);
  // 끝을 분 단위로 내려야 1분 정렬 구간이 하루 시작(정각)과 딱 맞물린다.
  const end = new Date(Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS);
  try {
    // 토큰 발급 실패(키 손상·시계 오차)도 아래 catch에서 일반 오류로 정규화한다.
    const token = await deps.getAccessToken();
    const projectId = deps.getProjectId();
    if (!token || !projectId) return { status: "unavailable", reason: "not-configured" };

    const hasWindow = end.getTime() > dayStart.getTime();
    const [reads, writes] = hasWindow
      ? await Promise.all([
          readFirstAvailableMetric(deps, token, projectId, READ_METRICS, dayStart, end),
          // 쓰기는 보조 정보다 — 실패해도 읽기 카드는 띄운다.
          readFirstAvailableMetric(deps, token, projectId, WRITE_METRICS, dayStart, end).catch(() => null),
        ])
      : [null, null];
    const readPoints = reads?.points ?? [];
    return {
      status: "ok",
      dayStart: dayStart.toISOString(),
      nextReset: nextQuotaReset(now).toISOString(),
      fetchedAt: now.toISOString(),
      reads: {
        total: sumUsage(readPoints),
        metric: reads?.metric ?? READ_METRICS[0],
        hourly: bucketUsageByHour(readPoints, dayStart, now),
      },
      writes: writes ? { total: sumUsage(writes.points) } : null,
    };
  } catch (error) {
    if (error instanceof MonitoringUnavailableError) return { status: "unavailable", reason: error.reason };
    console.error("firestore usage lookup failed:", error instanceof Error ? error.message : error);
    return { status: "unavailable", reason: "error" };
  }
}

let cached: { at: number; dayStart: string; value: Promise<FirestoreUsageResponse> } | null = null;

/** 인스턴스 안에서 1분 캐시 — 동시에 연 관리자 여럿의 요청도 한 번의 조회로 합친다. */
export function getFirestoreUsageToday(deps: FirestoreUsageDeps, now = new Date()): Promise<FirestoreUsageResponse> {
  const dayStart = quotaDayStart(now).toISOString();
  if (cached && cached.dayStart === dayStart && now.getTime() - cached.at < CACHE_TTL_MS) return cached.value;
  const value = computeFirestoreUsage(deps, now);
  cached = { at: now.getTime(), dayStart, value };
  // 실패 결과는 캐시에 남기지 않는다 — 역할을 부여한 직후 다시 누르면 바로 보여야 한다.
  const forget = () => { if (cached?.value === value) cached = null; };
  value.then((result) => { if (result.status !== "ok") forget(); }, forget);
  return value;
}

export function resetFirestoreUsageCacheForTest(): void {
  cached = null;
}
