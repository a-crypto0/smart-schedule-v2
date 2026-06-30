// src/services/monthly-usage.service.ts
// 이월(carryover) 계산용 월별 사용량 요약을 서버 캐시에서 가져온다.
// 달력이 과거월 원시 근무를 직접 읽던 것을 대체해 읽기를 크게 줄인다.
import { auth } from "@/lib/firebase";
import type { MonthlyUsageMap } from "@/utils/monthlyUsage";

async function getRequiredIdToken(): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error("User not authenticated");
  return currentUser.getIdToken();
}

/** 해당 연도의 (대상자×월×서비스) 사용시간 합계 맵을 반환한다. */
export async function fetchMonthlyUsage(year: number): Promise<MonthlyUsageMap> {
  const token = await getRequiredIdToken();
  const response = await fetch(`/api/reports/monthly-usage?year=${year}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Failed to fetch monthly usage");
  }
  const data = await response.json();
  return (data.usage ?? {}) as MonthlyUsageMap;
}
