// src/domain/schedule/summaryAggregation.ts
import type { Schedule } from "@/types";

export function groupSchedulesByClient(schedules: Schedule[]): Map<string, Schedule[]> {
  const grouped = new Map<string, Schedule[]>();
  schedules.forEach((schedule) => {
    const existing = grouped.get(schedule.clientId);
    if (existing) {
      existing.push(schedule);
    } else {
      grouped.set(schedule.clientId, [schedule]);
    }
  });
  return grouped;
}

export function getSchedulesForClient(grouped: Map<string, Schedule[]>, clientId: string): Schedule[] {
  return grouped.get(clientId) ?? [];
}

// ── 지원인력(worker) 본인 근무 집계 ──────────────────────────────
// 지원인력은 "이번 달 어느 대상자를 각각 몇시간 근무해 총 몇시간(급여)인가"를 본다.
// 한도/바우처가 아니라 본인 실적(실근무 + 가산) 중심.

interface WorkerServiceBreakdown {
  service: string;
  hours: number;   // 실근무 (휴게 공제 후)
  bonus: number;   // 가산
}

export interface WorkerClientSummary {
  clientId: string;
  clientName: string;
  hours: number;   // 실근무 합계
  bonus: number;   // 가산 합계
  total: number;   // hours + bonus (급여 기준 시간)
  count: number;
  byService: WorkerServiceBreakdown[];
}

export interface WorkerSummary {
  clients: WorkerClientSummary[];
  totalHours: number;  // 실근무 합계
  totalBonus: number;  // 가산 합계
  total: number;       // 총 근무시간 (급여 기준)
  totalCount: number;
}

/**
 * 한 지원인력의 월 근무를 대상자별 → 서비스별로 집계한다.
 * `isPublicHolidaySession`(시니어 공휴일 자동 카운트, 실근무 없음)은 제외.
 * 대상자/서비스는 총시간(실근무+가산) 내림차순으로 정렬한다.
 */
export function aggregateWorkerSchedules(schedules: Schedule[], workerId: string): WorkerSummary {
  const own = schedules.filter((s) => s.workerId === workerId && !s.isPublicHolidaySession);

  const clientMap = new Map<string, {
    clientName: string;
    hours: number;
    bonus: number;
    count: number;
    serviceMap: Map<string, { hours: number; bonus: number }>;
  }>();

  for (const s of own) {
    const h = s.hours ?? 0;
    const b = s.bonusHours ?? 0;
    const entry = clientMap.get(s.clientId) ?? {
      clientName: s.clientName,
      hours: 0, bonus: 0, count: 0, serviceMap: new Map(),
    };
    entry.clientName = s.clientName; // 최신 이름 유지
    entry.hours += h;
    entry.bonus += b;
    entry.count += 1;
    const sv = entry.serviceMap.get(s.service) ?? { hours: 0, bonus: 0 };
    sv.hours += h;
    sv.bonus += b;
    entry.serviceMap.set(s.service, sv);
    clientMap.set(s.clientId, entry);
  }

  const clients: WorkerClientSummary[] = [...clientMap.entries()]
    .map(([clientId, e]) => ({
      clientId,
      clientName: e.clientName,
      hours: e.hours,
      bonus: e.bonus,
      total: e.hours + e.bonus,
      count: e.count,
      byService: [...e.serviceMap.entries()]
        .map(([service, v]) => ({ service, hours: v.hours, bonus: v.bonus }))
        .sort((a, b) => (b.hours + b.bonus) - (a.hours + a.bonus)),
    }))
    .sort((a, b) => b.total - a.total);

  const totalHours = clients.reduce((sum, c) => sum + c.hours, 0);
  const totalBonus = clients.reduce((sum, c) => sum + c.bonus, 0);
  const totalCount = clients.reduce((sum, c) => sum + c.count, 0);

  return { clients, totalHours, totalBonus, total: totalHours + totalBonus, totalCount };
}

interface WorkerServiceTotal {
  service: string;
  hours: number;   // 실근무 합계
  bonus: number;   // 추가(가산) 합계
  total: number;   // hours + bonus
}

/**
 * 한 지원인력의 월 근무를 대상자 구분 없이 **바우처(서비스)별**로 합친다.
 * 인쇄 헤더의 "본인 현황"처럼 바우처별 실근무·추가·합계만 필요할 때 쓴다.
 * 총시간 내림차순 정렬.
 */
export function aggregateWorkerByService(summary: WorkerSummary): WorkerServiceTotal[] {
  const map = new Map<string, { hours: number; bonus: number }>();
  for (const client of summary.clients) {
    for (const sv of client.byService) {
      const prev = map.get(sv.service) ?? { hours: 0, bonus: 0 };
      prev.hours += sv.hours;
      prev.bonus += sv.bonus;
      map.set(sv.service, prev);
    }
  }
  return [...map.entries()]
    .map(([service, v]) => ({ service, hours: v.hours, bonus: v.bonus, total: v.hours + v.bonus }))
    .sort((a, b) => b.total - a.total);
}
