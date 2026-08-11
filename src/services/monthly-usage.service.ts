// src/services/monthly-usage.service.ts
// 이월 계산용 월별 사용량 요약을 서버 캐시 엔드포인트에서 가져온다.
// (달력이 연초~전월 근무를 직접 읽던 것을 대체 — 관리자 기준 수만 건 → 요약 1건)
import type { MonthlyUsageEntry } from "@/domain/schedule/monthlyUsage";
import { getRequiredIdToken } from "./api-client";

/**
 * `throughMonth`는 "이 달 **이전**까지만 필요하다"는 뜻이다(이월은 전월까지만 쓴다).
 * 넘기면 서버가 당월을 조립 대상에서 빼므로, 편집 중인 당월 저장이 캐시를 깨지 않는다.
 */
export async function fetchMonthlyUsage(
  year: number,
  opts?: { refresh?: boolean; throughMonth?: number },
): Promise<MonthlyUsageEntry[]> {
  const token = await getRequiredIdToken();
  const params = new URLSearchParams({ year: String(year) });
  if (opts?.refresh) params.set("refresh", "1");
  if (opts?.throughMonth !== undefined) params.set("through", String(opts.throughMonth));
  const response = await fetch(`/api/reports/monthly-usage?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Failed to load monthly usage");
  }
  const data = await response.json();
  return (data.entries ?? []) as MonthlyUsageEntry[];
}
