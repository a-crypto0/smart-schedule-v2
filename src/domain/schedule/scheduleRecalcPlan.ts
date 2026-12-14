// src/domain/schedule/scheduleRecalcPlan.ts
// 근무의 저장된 실근무(`hours`)·가산(`bonusHours`)·자정 분할 사본을 지금 규칙으로 다시 계산한 **갱신 계획** — Firestore 없는 순수 함수.
// 관리 › 데이터의 '근무 다시 계산'(`src/server/routes/admin/schedule-recalc.ts`)과 두 운영 스크립트(`scripts/migrate-recalc-surcharge-break.ts`·
// `scripts/migrate-midnight-split.ts`)가 함께 쓴다(설계 E32 — 분할 여부는 대상자 한 곳에서 읽는다). 계산은 저장 경로와 같은 도메인 함수다
// (`calcWork`·`allocateTypeADayBonusMinutes`).
import { shiftDate } from "@/domain/shared/dateHelpers";
import { calcWork } from "@/domain/schedule/workCalculation";
import {
  allocateTypeADayBonusMinutes,
  allocatedOrUncappedTypeABonusMinutes,
  TYPE_A_SIBLING_DATE_PADDING,
  typeAUnitGroupKeys,
} from "@/domain/schedule/typeABonusAllocation";
import { isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import { hasBreakDeduction, hasNoBonus, isTypeABonusService, SERVICE_NAMES } from "@/domain/service/serviceRegistry";

/**
 * 다시 계산할 수 있는 서비스 — 저장값이 계산 규칙(휴게·30분 격자·가산)에 달린 것. 능력표에서 뽑는다:
 * 가산이 있거나(활동지원·자부담 = 일 4h 캡 공유, 방문요양·방문목욕·돌봄코치·일용근로 = 근로기준법 가산) 휴게를 뺀다.
 * 주간활동·데이케어·시니어는 실근무가 근무 시간 그대로라 규칙이 바뀌어도 저장값이 같다.
 */
export const RECALC_SERVICES: readonly string[] = SERVICE_NAMES.filter((service) => !hasNoBonus(service) || hasBreakDeduction(service));

/**
 * 고칠 날짜 범위(YYYY-MM-DD, 양 끝 포함) — 이 날짜에 **걸친** 근무를 고친다: 시작일이 범위 안이거나, `from` 전날 밤 시작해 `from`으로
 * 넘어온 자정 넘김 근무(`isInRecalcRange`). 공휴일 하루 D가 바뀌면 D-1 밤 근무의 가산도 바뀌기 때문이다. 없는 쪽은 열려 있다.
 */
export interface RecalcRange {
  from?: string;
  to?: string;
}

/** 고른 서비스의 문제 — 스크립트 인자(`scripts/lib/recalcArgs.ts`)와 서버 경로가 같은 판정을 쓰고 말만 다르게 한다. */
export type RecalcServicesProblem =
  | { kind: "empty" }
  | { kind: "unknown"; services: string[] }
  | { kind: "split-type-a"; typeA: string[] };

/**
 * 고른 서비스를 능력표 순서로 정리한다. 활동지원·자부담은 일 4h 가산 캡을 나눠 가지므로 **둘 다 넣거나 둘 다 뺀다** —
 * 하나만 다시 배분하면 다른 쪽 몫을 모른 채 계산한다.
 */
export function normalizeRecalcServices(
  requested: readonly string[],
  allowed: readonly string[] = RECALC_SERVICES,
): { services: string[] } | { problem: RecalcServicesProblem } {
  const picked = [...new Set(requested.map((service) => service.trim()).filter(Boolean))];
  if (picked.length === 0) return { problem: { kind: "empty" } };
  const unknown = picked.filter((service) => !allowed.includes(service));
  if (unknown.length > 0) return { problem: { kind: "unknown", services: unknown } };
  const typeA = allowed.filter(isTypeABonusService);
  const pickedTypeA = picked.filter(isTypeABonusService);
  if (pickedTypeA.length > 0 && pickedTypeA.length < typeA.length) return { problem: { kind: "split-type-a", typeA } };
  return { services: allowed.filter((service) => picked.includes(service)) };
}

/**
 * 관리 화면에서 한 번에 고칠 수 있는 날짜 폭(양 끝 포함, 일). 넓으면 날짜를 나눠 여러 번 실행한다 — 스크립트는 범위 없이도 돈다.
 */
export const MAX_RECALC_RANGE_DAYS = 92;

/**
 * 관리 화면 한 번에 읽을 근무 상한 — **읽는 범위**(`scheduleReadRange`, 앞뒤 여유 포함)의 고른 서비스 근무 수. 하루 읽기 한도(50,000)와
 * 함수 실행 시간(쓰기는 배치마다 90건 — `src/server/schedules/scheduleUpdateBatches.ts`)을 함께 지킨다. 넘으면 날짜를 나눈다.
 */
export const MAX_RECALC_SCHEDULE_READS = 3000;

/** 고칠 범위의 날짜 수(양 끝 포함) — `from`·`to`는 YYYY-MM-DD. */
export function recalcRangeDays(range: Required<RecalcRange>): number {
  return Math.round((Date.parse(`${range.to}T00:00:00Z`) - Date.parse(`${range.from}T00:00:00Z`)) / 86_400_000) + 1;
}

/**
 * 읽을 근무의 시작일 범위 — 고칠 범위보다 앞뒤로 넓다. 활동지원·자부담의 캡 그룹(근무자|날짜)이 자정 분할로 이웃 날과 이어지므로
 * 저장·삭제 경로와 같은 여유(`TYPE_A_SIBLING_DATE_PADDING`)만큼 더 읽어야 그룹이 완전하다. 앞쪽은 하루 더 — `from` 전날 밤 시작한
 * 근무도 고칠 대상이라(`isInRecalcRange`) 그 근무부터 여유를 센다.
 */
export function scheduleReadRange(range: RecalcRange): RecalcRange {
  return {
    ...(range.from && { from: shiftDate(range.from, -(TYPE_A_SIBLING_DATE_PADDING + 1)) }),
    ...(range.to && { to: shiftDate(range.to, TYPE_A_SIBLING_DATE_PADDING) }),
  };
}

/** 읽을 공휴일 범위 — 읽은 근무 중 마지막 날 시작한 자정 넘김 근무의 익일까지. */
export function holidayReadRange(range: RecalcRange): RecalcRange {
  const read = scheduleReadRange(range);
  return { ...(read.from && { from: read.from }), ...(read.to && { to: shiftDate(read.to, 1) }) };
}

/** 그 근무가 고칠 날짜에 걸치는가 — 시작일이 범위 안이거나, `from` 전날 밤 시작해 `from`으로 넘어왔다. */
export function isInRecalcRange(row: { date: string; isOvernightEnd: boolean }, range: RecalcRange): boolean {
  if (range.to && row.date > range.to) return false;
  if (!range.from || row.date >= range.from) return true;
  return row.isOvernightEnd && row.date === shiftDate(range.from, -1);
}

/** 근무 문서에서 계산에 쓰는 값. 저장된 값(`hours`·`bonusHours`·`storedSplit`)은 비교에만 쓴다. */
export interface RecalcScheduleRow {
  id: string;
  clientId: string;
  workerId: string;
  date: string;
  startTime: string;
  endTime: string;
  isOvernightEnd: boolean;
  service: string;
  hours: number;
  bonusHours: number;
  /** 근무 문서에 지금 저장된 자정 분할 사본 */
  storedSplit: boolean;
}

/** 근무 1건의 갱신 — `after`의 null은 필드 지움(`toUpdateData`). */
export interface RecalcUpdate<T extends RecalcScheduleRow = RecalcScheduleRow> {
  row: T;
  after: Record<string, number | true | null>;
  message: string;
}

const differs = (a: number, b: number) => Math.abs(a - b) > 1e-9;

function describeChange(after: RecalcUpdate["after"], row: RecalcScheduleRow): string {
  const parts: string[] = [];
  if ("hours" in after) parts.push(`hours ${row.hours} → ${after.hours}`);
  if ("bonusHours" in after) parts.push(`bonusHours ${row.bonusHours} → ${after.bonusHours ?? "(삭제)"}`);
  if ("splitBonusAtMidnight" in after) parts.push(`split ${row.storedSplit} → ${after.splitBonusAtMidnight === true}`);
  return parts.join(", ");
}

/**
 * 다시 계산해 값이 달라지는 근무만 돌려준다(멱등 — 다시 돌리면 빈 목록).
 *
 * - 자정 분할 여부는 **대상자**(`splitClientIds` — `clients.splitBonusAtMidnight == true`)에서 읽는다. 근무의 사본은 대상자 설정을
 *   바꿔도 고쳐지지 않으므로(`src/server/routes/clients.ts`) 계산에 쓰지 않고, 활동지원·자부담에서 다르면 사본도 고친다.
 * - 활동지원·자부담: `bonusHours`만(일 4h 캡을 근무자·날짜 그룹으로 다시 배분). `rows`는 범위보다 넓게 읽은 것(`scheduleReadRange`)이고,
 *   범위 안 근무와 캡 그룹을 함께 쓰는 범위 밖 근무도 고친다 — 그룹의 한쪽만 고치면 합이 4h를 넘거나 모자란다.
 * - 그 밖(방문요양·방문목욕·돌봄코치·일용근로): 범위 안 근무의 `hours`·`bonusHours`를 `calcWork`로 — 저장 경로(`buildPendingScheduleWrite`)와 같다.
 * - `clientId`를 주면 그 대상자의 근무만 고칠 대상이다(자정 분할 변경 — `src/domain/schedule/scheduleRecalcTargets.ts`). 같은 인력의 다른
 *   대상자 활동지원·자부담 근무는 `rows`에 함께 넣어야 하고, 캡 그룹을 함께 쓸 때만 고친다.
 */
export function planScheduleRecalc<T extends RecalcScheduleRow>(
  rows: readonly T[],
  { splitClientIds, holidaySet, range = {}, clientId }: {
    splitClientIds: ReadonlySet<string>;
    holidaySet: Set<string>;
    range?: RecalcRange;
    clientId?: string;
  },
): Array<RecalcUpdate<T>> {
  const isTarget = (row: RecalcScheduleRow) => isInRecalcRange(row, range) && (clientId === undefined || row.clientId === clientId);
  const withSplit = rows.map((row) => ({ row, splitBonusAtMidnight: splitClientIds.has(row.clientId) }));
  const typeA = withSplit.filter(({ row }) => isTypeABonusService(row.service));
  const typeAInputs = typeA.map(({ row, splitBonusAtMidnight }) => ({ ...row, splitBonusAtMidnight }));
  const allocation = allocateTypeADayBonusMinutes(typeAInputs, holidaySet);
  // 그룹은 대상자 설정(고친 뒤)과 근무에 남은 사본(고치기 전 — 다음 저장이 형제를 모을 때 이것을 본다) 둘 다로 센다. 사본이 낡은 근무를
  // 사본 쪽 그룹에서 빼면 그 그룹의 다른 근무 몫도 바뀌고, 범위 밖 근무의 낡은 사본이 범위 안 그룹에 걸려 있으면 그 사본도 지워야 한다.
  const groupKeys = (input: (typeof typeAInputs)[number], index: number) => [
    ...typeAUnitGroupKeys(input),
    ...typeAUnitGroupKeys({ ...input, splitBonusAtMidnight: typeA[index].row.storedSplit }),
  ];
  const touchedGroups = new Set<string>();
  typeAInputs.forEach((input, index) => {
    if (isVacantWorkerId(input.workerId) || !isTarget(input)) return;
    groupKeys(input, index).forEach((key) => touchedGroups.add(key));
  });

  const updates: Array<RecalcUpdate<T>> = [];
  typeAInputs.forEach((input, index) => {
    const { row } = typeA[index];
    const shared = !isVacantWorkerId(input.workerId) && groupKeys(input, index).some((key) => touchedGroups.has(key));
    if (!isTarget(input) && !shared) return;
    const after: RecalcUpdate["after"] = {};
    const bonusHours = allocatedOrUncappedTypeABonusMinutes(input, allocation, holidaySet) / 60;
    if (differs(row.bonusHours, bonusHours)) after.bonusHours = bonusHours > 0 ? bonusHours : null;
    if (row.storedSplit !== input.splitBonusAtMidnight) after.splitBonusAtMidnight = input.splitBonusAtMidnight ? true : null;
    if (Object.keys(after).length > 0) updates.push({ row, after, message: describeChange(after, row) });
  });

  for (const { row, splitBonusAtMidnight } of withSplit) {
    if (isTypeABonusService(row.service) || !isTarget(row)) continue;
    const calc = calcWork({ ...row, splitBonusAtMidnight }, holidaySet);
    const hours = calc.effectiveMinutes / 60;
    const bonusHours = calc.bonusMinutes / 60;
    const after: RecalcUpdate["after"] = {};
    if (differs(row.hours, hours)) after.hours = hours;
    if (differs(row.bonusHours, bonusHours)) after.bonusHours = bonusHours > 0 ? bonusHours : null;
    if (Object.keys(after).length > 0) updates.push({ row, after, message: describeChange(after, row) });
  }
  return updates;
}
