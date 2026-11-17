// src/domain/voucher/workerMonthClientSummary.ts
// 지원인력 근무표 열람의 "대상자별 현황" — 한 인력의 한 달 근무를 대상자 → 서비스로 합친다.
//
// 열람자는 다른 팀 지원인력도 볼 수 있지만 대상자는 담당·팀 범위만 볼 수 있다. 그래서 범위 밖
// 대상자는 **이름·id 없이** "다른 팀 대상자 A"로만 내보낸다. 이 함수는 서버에서 돌고, 응답에
// 대상자 식별자가 실리지 않게 하는 것이 이 함수의 몫이다.
//
// 월 귀속은 급여·근무자 실적과 같은 **시작일 기준**이다(CLAUDE.md "월 경계").
import { isLtcRateService, ltcAmountOf } from "@/domain/service/voucherPricing";
import type { Schedule, UnitPrice, WorkerMonthClientRow, WorkerMonthSummary } from "@/types";

export interface SummaryClientInfo {
  name: string;
  ltcGrade?: string;
  /** 열람자가 이 대상자를 볼 수 있는가(담당 ∪ 팀, 관리자는 전부) */
  visible: boolean;
}

interface Input {
  schedules: Schedule[];
  workerId: string;
  monthPrefix: string;
  clients: Map<string, SummaryClientInfo>;
  unitPrices: UnitPrice[];
  holidaySet: Set<string>;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function anonymousLabel(index: number): string {
  return `다른 팀 대상자 ${index < 26 ? String.fromCharCode(65 + index) : index + 1}`;
}

export function summarizeWorkerMonthByClient({
  schedules, workerId, monthPrefix, clients, unitPrices, holidaySet,
}: Input): WorkerMonthSummary {
  const own = schedules.filter((s) =>
    s.workerId === workerId && s.date.startsWith(monthPrefix) && !s.isPublicHolidaySession);

  let missingUnitPrice = false;
  const byClient = new Map<string, Map<string, { hours: number; bonus: number; count: number; amount?: number }>>();
  const shiftIdsByClient = new Map<string, string[]>();
  for (const schedule of own) {
    const services = byClient.get(schedule.clientId) ?? new Map();
    const row = services.get(schedule.service) ?? { hours: 0, bonus: 0, count: 0 };
    row.hours += schedule.hours ?? 0;
    row.bonus += schedule.bonusHours ?? 0;
    row.count += 1;
    if (isLtcRateService(schedule.service)) {
      const amount = ltcAmountOf(
        schedule.service, clients.get(schedule.clientId)?.ltcGrade, schedule.hours ?? 0, schedule.date, unitPrices, holidaySet,
      );
      if (amount === 0 && (schedule.hours ?? 0) > 0) missingUnitPrice = true;
      row.amount = (row.amount ?? 0) + amount;
    }
    services.set(schedule.service, row);
    byClient.set(schedule.clientId, services);
    shiftIdsByClient.set(schedule.clientId, [...(shiftIdsByClient.get(schedule.clientId) ?? []), schedule.id]);
  }

  const rows = [...byClient.entries()].map(([clientId, services]) => {
    const serviceRows = [...services.entries()]
      .map(([service, v]) => ({
        service, hours: round2(v.hours), bonus: round2(v.bonus), count: v.count,
        ...(v.amount !== undefined && { amount: v.amount }),
      }))
      .sort((a, b) => (b.hours + b.bonus) - (a.hours + a.bonus));
    const amounts = serviceRows.filter((row) => row.amount !== undefined);
    return {
      clientId,
      hours: round2(serviceRows.reduce((sum, row) => sum + row.hours, 0)),
      bonus: round2(serviceRows.reduce((sum, row) => sum + row.bonus, 0)),
      count: serviceRows.reduce((sum, row) => sum + row.count, 0),
      ...(amounts.length > 0 && { amount: amounts.reduce((sum, row) => sum + (row.amount ?? 0), 0) }),
      services: serviceRows,
      shiftIds: shiftIdsByClient.get(clientId) ?? [],
    };
  }).sort((a, b) => (b.hours + b.bonus) - (a.hours + a.bonus));

  // 익명 라벨은 정렬 뒤에 붙인다 — 같은 달을 다시 열어도 같은 대상자가 같은 글자를 받는다
  // (근무가 바뀌어 순위가 바뀌면 글자도 바뀐다. 사람을 특정하는 키가 아니다).
  let anonymousIndex = 0;
  const clientRows: WorkerMonthClientRow[] = rows.map(({ clientId, ...row }, index) => {
    const info = clients.get(clientId);
    if (info?.visible) return { key: `c${index}`, name: info.name, visible: true, ...row };
    return { key: `c${index}`, name: anonymousLabel(anonymousIndex++), visible: false, ...row };
  });

  const withAmount = clientRows.filter((row) => row.amount !== undefined);
  return {
    clients: clientRows,
    totalHours: round2(clientRows.reduce((sum, row) => sum + row.hours, 0)),
    totalBonus: round2(clientRows.reduce((sum, row) => sum + row.bonus, 0)),
    totalCount: clientRows.reduce((sum, row) => sum + row.count, 0),
    ...(withAmount.length > 0 && { totalAmount: withAmount.reduce((sum, row) => sum + (row.amount ?? 0), 0) }),
    missingUnitPrice,
  };
}
