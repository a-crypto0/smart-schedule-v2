// src/services/monthly-usage.service.ts
// 이월 계산용 월별 사용량 요약을 서버 캐시 엔드포인트에서 가져온다.
// (달력이 연초~전월 근무를 직접 읽던 것을 대체 — 관리자 기준 수만 건 → 요약 1건)
import type { MonthlyUsageEntry } from "@/domain/schedule/monthlyUsage";
import { getRequiredIdToken } from "./api-client";

export interface MonthlyUsageResponse {
  entries: MonthlyUsageEntry[];
  /**
   * 서버가 요청당 재계산 예산(A3-004) 때문에 아직 계산하지 못한 달. 비어 있지 않으면 `entries`는 그 달이 빠진
   * **부분 결과**라 이월 계산에 쓰면 안 된다(빠진 달이 사용 0으로 잡혀 이월이 부푼다) — 다시 요청해 이어 받는다.
   */
  pendingMonths: string[];
}

/**
 * `throughMonth`는 "이 달 **이전**까지만 필요하다"는 뜻이다(이월은 전월까지만 쓴다).
 * 넘기면 서버가 당월을 조립 대상에서 빼므로, 편집 중인 당월 저장이 캐시를 깨지 않는다.
 */
export async function fetchMonthlyUsage(
  year: number,
  opts?: { refresh?: boolean; throughMonth?: number },
): Promise<MonthlyUsageResponse> {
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
  return {
    entries: (data.entries ?? []) as MonthlyUsageEntry[],
    pendingMonths: Array.isArray(data.pendingMonths) ? data.pendingMonths as string[] : [],
  };
}
