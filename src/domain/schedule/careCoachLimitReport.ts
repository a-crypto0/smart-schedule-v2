// src/domain/schedule/careCoachLimitReport.ts
// 실근무를 다시 계산한 뒤 **알리기만** 하는 돌봄코치 한도 넘침(설계 E41 — 고치지 않는다). 휴게 새 규칙(D6-12)은 정확히 4시간 근무의
// 실근무를 3.5h → 4h로 늘려, 저장 때 통과한 근무가 지금 값으로는 한도를 넘을 수 있다. Firestore 없는 순수 함수 — 읽기는 관리 화면의
// '근무 다시 계산'(`src/server/routes/admin/schedule-recalc.ts`)과 재계산 스크립트가 한다.
import { calcCareCoachUsedHoursForYear } from "@/domain/schedule/careCoachLimit";
import { isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import type { Schedule } from "@/types";
import type { RecalcRange, RecalcUpdate } from "@/domain/schedule/scheduleRecalcPlan";
import { voucherKindOfService } from "@/domain/service/serviceRegistry";

/**
 * 인력 1명의 그 달 돌봄코치 실근무 상한 — 60시간 **미만**만 허용한다(설계 결정 D6-08, 59.5h까지). 서버 가드(설계 E36)가 생기면
 * 그 상수를 가져다 쓴다 — 지금은 저장 경로에 이 판정이 없어 여기 하나뿐이다.
 */
export const CARE_COACH_WORKER_MONTHLY_LIMIT_HOURS = 60;

type CareCoachRow = Pick<Schedule, "id" | "clientId" | "workerId" | "service" | "date" | "startTime" | "endTime" | "isOvernightEnd" | "hours">;

/** 계획에 든 근무는 새 실근무로 바꾼 사본 — dry-run에서도 재계산 뒤 모습으로 센다. */
export function withPlannedHours<T extends CareCoachRow>(rows: readonly T[], plan: readonly RecalcUpdate[]): T[] {
  const planned = new Map(plan.flatMap(({ row, after }) => (typeof after.hours === "number" ? [[row.id, after.hours] as const] : [])));
  return rows.map((row) => (planned.has(row.id) ? { ...row, hours: planned.get(row.id)! } : row));
}

function lastDayOfMonth(month: string): string {
  const [year, monthIndex] = month.split("-").map(Number);
  return `${month}-${String(new Date(Date.UTC(year, monthIndex, 0)).getUTCDate()).padStart(2, "0")}`;
}

export interface WorkerMonthlyOverCap {
  workerId: string;
  /** YYYY-MM — 근무 시작일의 달(근무자 실적과 같은 귀속) */
  month: string;
  hours: number;
  /** 고친 범위가 그 달의 일부만 덮어 합이 모자랄 수 있다 */
  partial: boolean;
}

/**
 * 인력별·달별 돌봄코치 실근무 합이 상한 이상인 것 — `rows`는 읽은 근무(재계산 뒤 값)이고 **시작일**이 범위 안인 것만 센다(달 귀속이
 * 시작일이라 `from` 전날 밤 근무는 앞 달 몫이다). 공백 근무는 인력이 없어 빼고 센다.
 * 합은 분으로 센다 — 시간(소수)을 더하면 2.4h × 25 = 59.99…h처럼 딱 60시간이 상한 아래로 보인다.
 */
export function findWorkerMonthlyOverCap(rows: readonly CareCoachRow[], range: RecalcRange): WorkerMonthlyOverCap[] {
  const totalMinutes = new Map<string, number>();
  for (const row of rows) {
    if (voucherKindOfService(row.service) !== "careCoach" || isVacantWorkerId(row.workerId)) continue;
    if ((range.from && row.date < range.from) || (range.to && row.date > range.to)) continue;
    const key = `${row.workerId}|${row.date.slice(0, 7)}`;
    totalMinutes.set(key, (totalMinutes.get(key) ?? 0) + Math.round(row.hours * 60));
  }
  return [...totalMinutes]
    .filter(([, minutes]) => minutes >= CARE_COACH_WORKER_MONTHLY_LIMIT_HOURS * 60)
    .map(([key, minutes]) => {
      const [workerId, month] = key.split("|");
      const partial = Boolean((range.from && range.from > `${month}-01`) || (range.to && range.to < lastDayOfMonth(month)));
      return { workerId, month, hours: minutes / 60, partial };
    })
    .sort((a, b) => a.month.localeCompare(b.month) || a.workerId.localeCompare(b.workerId));
}

export interface ClientAnnualOverLimit {
  clientId: string;
  /** YYYY */
  year: string;
  usedHours: number;
  /** 대상자의 연간 한도 — null이면 값이 잘못돼 저장이 막히는 대상자(`invalid-client-limit`) */
  limitHours: number | null;
}

/**
 * (대상자, 해)마다 그 해 돌봄코치 누계가 한도를 넘는 것. `pool`은 저장 경로와 같은 조회(전년 12/31 ~ 그해 12/31)의 근무를
 * 재계산 뒤 값으로 바꾼 것이고, 누계는 저장 판정과 같은 `calcCareCoachUsedHoursForYear`(연말 야간 근무는 해마다 귀속분만)다.
 */
export function findClientAnnualOverLimit(
  pools: ReadonlyArray<{ clientId: string; year: string; limitHours: number | null; pool: readonly CareCoachRow[] }>,
): ClientAnnualOverLimit[] {
  return pools.flatMap(({ clientId, year, limitHours, pool }) => {
    const usedHours = calcCareCoachUsedHoursForYear(clientId, year, pool);
    return limitHours === null || usedHours > limitHours ? [{ clientId, year, usedHours, limitHours }] : [];
  });
}
