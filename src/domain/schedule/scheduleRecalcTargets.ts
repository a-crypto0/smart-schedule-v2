// src/domain/schedule/scheduleRecalcTargets.ts
// '근무 다시 계산'을 무엇을 바꾼 화면에서 부를 때의 대상(설계 E32 — D6-03): 공휴일 저장은 바뀐 날짜들, 자정 분할 변경은 대상자 한 명.
// 정산이 끝났을 수 있는 지난 달은 기본으로 빼고(`splitSettledDates`), 날짜들은 읽는 범위가 겹치지 않게 묶는다(`recalcRangesForDates`).
// 계획은 관리 › 데이터와 같은 `planScheduleRecalc`(`src/domain/schedule/scheduleRecalcPlan.ts`)다.
import { shiftDate } from "@/domain/shared/dateHelpers";
import { isTypeABonusService } from "@/domain/service/serviceRegistry";
import { MAX_RECALC_RANGE_DAYS, RECALC_SERVICES, scheduleReadRange, type RecalcRange } from "@/domain/schedule/scheduleRecalcPlan";

/** 공휴일 변경 한 번에 다시 계산할 수 있는 날짜 수 — 한 해를 처음 불러오면 ≈18일이 바뀐다. */
export const MAX_RECALC_DATES = 31;

/** 공휴일은 가산을 바꾸므로 다시 계산할 수 있는 서비스 전부. */
export const HOLIDAY_RECALC_SERVICES: readonly string[] = RECALC_SERVICES;

/** 자정 분할은 활동지원·자부담의 일 4h 가산 캡만 바꾼다(`capTypeABonusMinutes` — `src/domain/schedule/workCalculation.ts`). */
export const SPLIT_RECALC_SERVICES: readonly string[] = RECALC_SERVICES.filter(isTypeABonusService);

/**
 * 날짜들(YYYY-MM-DD)을 고칠 범위로 묶는다 — 읽는 범위(`scheduleReadRange`)가 겹치거나 맞닿는 날짜는 한 범위로. 묶인 범위의 사이 날짜도
 * 다시 계산하지만 바뀐 것이 없으면 쓰지 않는다(멱등). 묶은 범위끼리는 읽는 범위가 떨어져 있어 한 근무가 두 범위에 들지 않고,
 * 캡 그룹(인력·날짜 — 자정 분할은 이웃 날까지)도 범위를 넘나들지 않는다.
 */
export function recalcRangesForDates(dates: readonly string[]): Array<Required<RecalcRange>> {
  const ranges: Array<Required<RecalcRange>> = [];
  for (const date of [...new Set(dates)].sort()) {
    const last = ranges.at(-1);
    const readFrom = scheduleReadRange({ from: date }).from ?? date;
    const lastReadTo = last ? scheduleReadRange({ to: last.to }).to ?? last.to : "";
    if (last && readFrom <= shiftDate(lastReadTo, 1)) last.to = date;
    else ranges.push({ from: date, to: date });
  }
  return ranges;
}

/** 이번 달 1일(`today`는 YYYY-MM-DD) 앞의 날짜는 정산이 끝났을 수 있어 기본으로 뺀다 — 사람이 고르면 넣는다. */
export function splitSettledDates(dates: readonly string[], today: string): { current: string[]; past: string[] } {
  const monthStart = `${today.slice(0, 7)}-01`;
  const sorted = [...new Set(dates)].sort();
  return { current: sorted.filter((date) => date >= monthStart), past: sorted.filter((date) => date < monthStart) };
}

/** 대상자 한 명의 근무를 고칠 범위 — 이번 달 1일부터 화면 한 번의 최대 폭(`MAX_RECALC_RANGE_DAYS`). 지난 달은 빼고, 그보다 먼 근무는 드물다. */
export function upcomingRecalcRange(today: string): Required<RecalcRange> {
  const from = `${today.slice(0, 7)}-01`;
  return { from, to: shiftDate(from, MAX_RECALC_RANGE_DAYS - 1) };
}
