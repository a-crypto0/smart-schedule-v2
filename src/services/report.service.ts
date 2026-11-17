// src/services/report.service.ts
// 급여/자부담 요약을 서버 캐시 엔드포인트에서 가져온다(월 전체 schedules 직접 구독 대체).
import type { PayrollSummary } from "@/domain/payroll/payroll";
import type { SelfPaySummary } from "@/domain/payroll/selfPay";
import { apiJson } from "./api-client";

async function fetchReport<T>(
  path: string,
  year: number,
  month: number,
  refresh: boolean,
): Promise<T> {
  const params = new URLSearchParams({ year: String(year), month: String(month) });
  if (refresh) params.set("refresh", "1");
  const data = await apiJson<{ summary: T }>(`${path}?${params.toString()}`, { fallback: "Failed to load report" });
  return data.summary;
}

export function fetchPayrollSummary(
  year: number,
  month: number,
  opts?: { refresh?: boolean },
): Promise<PayrollSummary> {
  return fetchReport("/api/reports/payroll", year, month, opts?.refresh ?? false);
}

export function fetchSelfPaySummary(
  year: number,
  month: number,
  opts?: { refresh?: boolean },
): Promise<SelfPaySummary> {
  return fetchReport("/api/reports/self-pay", year, month, opts?.refresh ?? false);
}
