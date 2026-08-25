// src/domain/schedule/workerMonthStats.ts
// 근무자별 월 실적 집계 — 현황 패널의 "지원인력별" 목록.
//
// 대상자 한도(clientMonthSummary)와 달리 **시작일(문서 date) 기준**으로 귀속한다.
// 자정 분할은 대상자 월 한도 정합을 위한 것이고, 근무자 실적은 급여 월 귀속 관행을 따른다.
import type { Schedule } from "@/types";

export interface WorkerMonthStat {
  id: string;
  name: string;
  total: number;
  byService: Record<string, number>;
  /** 서비스별 건수 — 요양급여는 방문 횟수가 청구 단위라 시간만으로는 읽히지 않는다. */
  countByService: Record<string, number>;
  memo?: string;
}

/**
 * 근무자별 (실근무 + 가산) 합계와 서비스별 시간·건수.
 *
 * 동명이인이 합쳐지지 않도록 workerId로 집계하고 이름은 표시용으로만 쓴다.
 * 시니어 공휴일 자동 카운트 행은 실제 근무가 아니므로 제외한다.
 * 합계 내림차순으로 정렬한다.
 */
export function buildWorkerMonthStats(
  monthStartSchedules: Schedule[],
  /** workerId → 메모(홈 "담당 지원인력" 카드와 같은 자유 메모). 없으면 생략된다. */
  workerMemoById: Map<string, string>,
): WorkerMonthStat[] {
  const map = new Map<string, {
    name: string;
    total: number;
    byService: Record<string, number>;
    countByService: Record<string, number>;
  }>();

  for (const s of monthStartSchedules) {
    if (s.isPublicHolidaySession) continue;
    const hours = (s.hours ?? 0) + (s.bonusHours ?? 0);
    const prev = map.get(s.workerId) ?? { name: s.workerName, total: 0, byService: {}, countByService: {} };
    prev.total += hours;
    prev.byService[s.service] = (prev.byService[s.service] ?? 0) + hours;
    prev.countByService[s.service] = (prev.countByService[s.service] ?? 0) + 1;
    map.set(s.workerId, prev);
  }

  return [...map.entries()]
    .map(([id, { name, total, byService, countByService }]) => ({
      id, name, total, byService, countByService, memo: workerMemoById.get(id),
    }))
    .sort((a, b) => b.total - a.total);
}
