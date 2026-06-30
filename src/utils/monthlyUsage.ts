// src/utils/monthlyUsage.ts
// 이월(carryover) 계산용 월별 사용량 집계 — Firebase 의존성 없는 순수 헬퍼.
//
// 이월 계산은 "대상자별·월별 서비스 사용시간 합계"만 필요로 한다(carryover.ts).
// 달력이 과거월 원시 근무(최대 수천~수만 건)를 직접 읽던 것을, 서버가 한 번 집계해
// 작은 요약 맵으로 내려주고 달력은 그 합계를 합성 근무로 복원해 그대로 쓰도록 한다.
// 이렇게 하면 carryover.ts / SummaryPanel은 변경 없이 동작하면서 읽기를 크게 줄인다.

import type { Schedule } from "@/types";

/** 이월 계산에 필요한 서비스 — 이 두 가지만 집계/전송한다(요약 크기 최소화). */
export const CARRYOVER_USAGE_SERVICES = ["활동지원", "돌봄코치"] as const;

/** clientId → "YYYY-MM" → service → 합산 hours */
export type MonthlyUsageMap = Record<string, Record<string, Record<string, number>>>;

type UsageSchedule = Pick<Schedule, "clientId" | "date" | "service" | "hours">;

/** 근무 목록을 (대상자 × 월 × 서비스) 시간 합계로 집계한다. */
export function summarizeMonthlyUsage(schedules: UsageSchedule[]): MonthlyUsageMap {
  const allowed = new Set<string>(CARRYOVER_USAGE_SERVICES);
  const map: MonthlyUsageMap = {};
  for (const s of schedules) {
    if (!allowed.has(s.service)) continue;
    const hours = s.hours ?? 0;
    if (hours === 0) continue;
    const month = s.date.slice(0, 7);
    const byMonth = (map[s.clientId] ??= {});
    const byService = (byMonth[month] ??= {});
    byService[s.service] = (byService[s.service] ?? 0) + hours;
  }
  return map;
}

/** 두 사용량 맵을 병합한다(연도 경계 이월 시 전년도 맵 합치기 등). 같은 (client, month)는 b가 우선. */
export function mergeMonthlyUsage(a: MonthlyUsageMap, b: MonthlyUsageMap): MonthlyUsageMap {
  const merged: MonthlyUsageMap = {};
  for (const [clientId, months] of Object.entries(a)) merged[clientId] = { ...months };
  for (const [clientId, months] of Object.entries(b)) {
    merged[clientId] = { ...(merged[clientId] ?? {}), ...months };
  }
  return merged;
}

/**
 * 사용량 맵을 carryover.ts가 소비하는 합성 Schedule[]로 복원한다.
 * carryover.ts는 clientId·service·date·hours만 보므로 나머지 필드는 자리표시자로 채운다.
 * @param clientScope null이면 맵의 모든 대상자, 배열이면 해당 대상자만.
 * @param startMonth "YYYY-MM" 포함 시작월, endMonth "YYYY-MM" 포함 종료월.
 */
export function monthlyUsageToSchedules(
  usage: MonthlyUsageMap,
  clientScope: string[] | null,
  startMonth: string,
  endMonth: string,
): Schedule[] {
  const allow = clientScope ? new Set(clientScope) : null;
  const result: Schedule[] = [];
  for (const [clientId, months] of Object.entries(usage)) {
    if (allow && !allow.has(clientId)) continue;
    for (const [month, services] of Object.entries(months)) {
      if (month < startMonth || month > endMonth) continue;
      for (const [service, hours] of Object.entries(services)) {
        if (!hours) continue;
        result.push({
          id: `usage:${clientId}:${month}:${service}`,
          date: `${month}-01`,
          clientId,
          clientName: "",
          service,
          workerId: "",
          workerName: "",
          startTime: "00:00",
          endTime: "00:00",
          hours,
          note: "",
          createdBy: "",
          updatedBy: "",
          createdAt: `${month}-01T00:00:00.000Z`,
          updatedAt: `${month}-01T00:00:00.000Z`,
        } as Schedule);
      }
    }
  }
  return result;
}
