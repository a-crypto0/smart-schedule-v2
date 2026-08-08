// src/services/monthly-usage.service.ts
// 이월 계산용 월별 사용량 요약을 서버 캐시 엔드포인트에서 가져온다.
// (달력이 연초~전월 근무를 직접 읽던 것을 대체 — 관리자 기준 수만 건 → 요약 1건)
import type { MonthlyUsageEntry } from "@/domain/schedule/monthlyUsage";
import { getRequiredIdToken } from "./api-client";

export async function fetchMonthlyUsage(
  year: number,
  opts?: { refresh?: boolean },
): Promise<MonthlyUsageEntry[]> {
  const token = await getRequiredIdToken();
  const params = new URLSearchParams({ year: String(year) });
  if (opts?.refresh) params.set("refresh", "1");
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
