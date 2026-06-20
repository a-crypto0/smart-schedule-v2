// src/services/report.service.ts
// 급여/자부담 요약을 서버 캐시 엔드포인트에서 가져온다(월 전체 schedules 직접 구독 대체).
import { auth } from "@/lib/firebase";
import type { PayrollSummary } from "@/utils/payroll";
import type { SelfPaySummary } from "@/utils/selfPay";

async function getRequiredIdToken(): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error("User not authenticated");
  return currentUser.getIdToken();
}

async function fetchReport<T>(
  path: string,
  year: number,
  month: number,
  refresh: boolean,
): Promise<T> {
  const token = await getRequiredIdToken();
  const params = new URLSearchParams({ year: String(year), month: String(month) });
  if (refresh) params.set("refresh", "1");
  const response = await fetch(`${path}?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Failed to load report");
  }
  const data = await response.json();
  return data.summary as T;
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
