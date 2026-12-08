// scripts/lib/scheduleRecalcPlan.ts
// 근무의 저장된 실근무(`hours`)·가산(`bonusHours`)·자정 분할 사본을 지금 규칙으로 다시 계산한 **갱신 계획** — Firestore 없는 순수 함수.
// `scripts/migrate-recalc-surcharge-break.ts`와 `scripts/migrate-midnight-split.ts`가 함께 쓴다(설계 E32 — 두 스크립트가 분할 여부를
// 대상자 한 곳에서 읽는다). 계산은 저장 경로와 같은 도메인 함수다(`calcWork`·`allocateTypeADayBonusMinutes`).
import { SERVICES } from "@/constants";
import { shiftDate } from "@/domain/shared/dateHelpers";
import { calcWork } from "@/domain/schedule/workCalculation";
import {
  allocateTypeADayBonusMinutes,
  allocatedOrUncappedTypeABonusMinutes,
  TYPE_A_SIBLING_DATE_PADDING,
  typeAUnitGroupKeys,
} from "@/domain/schedule/typeABonusAllocation";
import { isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import { hasBreakDeduction, hasNoBonus, isTypeABonusService } from "@/domain/service/serviceRegistry";

/**
 * 다시 계산할 수 있는 서비스 — 저장값이 계산 규칙(휴게·30분 격자·가산)에 달린 것. 능력표에서 뽑는다:
 * 가산이 있거나(활동지원·자부담 = 일 4h 캡 공유, 방문요양·방문목욕·돌봄코치·일용근로 = 근로기준법 가산) 휴게를 뺀다.
 * 주간활동·데이케어·시니어는 실근무가 근무 시간 그대로라 규칙이 바뀌어도 저장값이 같다.
 */
export const RECALC_SERVICES: readonly string[] = SERVICES.filter((service) => !hasNoBonus(service) || hasBreakDeduction(service));

/**
 * 고칠 날짜 범위(YYYY-MM-DD, 양 끝 포함) — 이 날짜에 **걸친** 근무를 고친다: 시작일이 범위 안이거나, `from` 전날 밤 시작해 `from`으로
 * 넘어온 자정 넘김 근무(`isInRecalcRange`). 공휴일 하루 D가 바뀌면 D-1 밤 근무의 가산도 바뀌기 때문이다. 없는 쪽은 열려 있다.
 */
export interface RecalcRange {
  from?: string;
  to?: string;
}

export interface RecalcArgs {
  range: RecalcRange;
  services: string[];
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function parseDateArg(name: string, value: string): string {
  const parsed = new Date(`${value}T00:00:00Z`);
  if (!DATE_PATTERN.test(value) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new Error(`--${name}=${value}: 날짜는 YYYY-MM-DD로 적습니다(예: --${name}=2026-12-01).`);
  }
  return value;
}

/** 범위·서비스 인자의 잘못 적은 모양 — 그냥 두면 인자가 없는 것으로 읽혀 전 기간·전 서비스로 넓어진다. */
const MISTYPED_ARG = /^--(from|to|services?)(?:=|$)/;

/**
 * `--from=YYYY-MM-DD`·`--to=YYYY-MM-DD`(그 날짜에 걸친 근무, 양 끝 포함)·`--services=돌봄코치,일용근로`.
 * 활동지원·자부담은 일 4h 가산 캡을 나눠 가지므로 **둘 다 넣거나 둘 다 뺀다** — 하나만 다시 배분하면 다른 쪽 몫을 모른 채 계산한다.
 * `--from 2026-12-01`(띄어 씀)·`--service=`(단수)는 거부한다 — 조용히 넘기면 범위가 전 기간으로 넓어진다.
 */
export function parseRecalcArgs(argv: readonly string[], allowed: readonly string[] = RECALC_SERVICES): RecalcArgs {
  for (const arg of argv) {
    const match = MISTYPED_ARG.exec(arg);
    if (match && (match[1] === "service" || !arg.includes("="))) {
      throw new Error(`${arg}: --from=YYYY-MM-DD · --to=YYYY-MM-DD · --services=서비스,서비스 처럼 '='로 붙여 적습니다.`);
    }
  }
  const value = (name: string) => argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
  const fromArg = value("from");
  const toArg = value("to");
  const range: RecalcRange = {
    ...(fromArg !== undefined && { from: parseDateArg("from", fromArg) }),
    ...(toArg !== undefined && { to: parseDateArg("to", toArg) }),
  };
  if (range.from && range.to && range.from > range.to) {
    throw new Error(`--from(${range.from})이 --to(${range.to})보다 늦습니다.`);
  }

  const servicesArg = value("services");
  const services = servicesArg === undefined
    ? [...allowed]
    : [...new Set(servicesArg.split(",").map((service) => service.trim()).filter(Boolean))];
  if (services.length === 0) throw new Error("--services가 비어 있습니다.");
  const unknown = services.filter((service) => !allowed.includes(service));
  if (unknown.length > 0) {
    throw new Error(`--services: 다시 계산할 수 없는 서비스 ${unknown.join(", ")} — 고를 수 있는 것: ${allowed.join(", ")}`);
  }
  const typeA = allowed.filter(isTypeABonusService);
  const pickedTypeA = services.filter(isTypeABonusService);
  if (pickedTypeA.length > 0 && pickedTypeA.length < typeA.length) {
    throw new Error(`--services: ${typeA.join("·")}는 가산 일 4h 캡을 나눠 가져 함께 넣거나 함께 뺍니다.`);
  }
  return { range, services: allowed.filter((service) => services.includes(service)) };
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
 */
export function planScheduleRecalc<T extends RecalcScheduleRow>(
  rows: readonly T[],
  { splitClientIds, holidaySet, range = {} }: { splitClientIds: ReadonlySet<string>; holidaySet: Set<string>; range?: RecalcRange },
): Array<RecalcUpdate<T>> {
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
    if (isVacantWorkerId(input.workerId) || !isInRecalcRange(input, range)) return;
    groupKeys(input, index).forEach((key) => touchedGroups.add(key));
  });

  const updates: Array<RecalcUpdate<T>> = [];
  typeAInputs.forEach((input, index) => {
    const { row } = typeA[index];
    const shared = !isVacantWorkerId(input.workerId) && groupKeys(input, index).some((key) => touchedGroups.has(key));
    if (!isInRecalcRange(input, range) && !shared) return;
    const after: RecalcUpdate["after"] = {};
    const bonusHours = allocatedOrUncappedTypeABonusMinutes(input, allocation, holidaySet) / 60;
    if (differs(row.bonusHours, bonusHours)) after.bonusHours = bonusHours > 0 ? bonusHours : null;
    if (row.storedSplit !== input.splitBonusAtMidnight) after.splitBonusAtMidnight = input.splitBonusAtMidnight ? true : null;
    if (Object.keys(after).length > 0) updates.push({ row, after, message: describeChange(after, row) });
  });

  for (const { row, splitBonusAtMidnight } of withSplit) {
    if (isTypeABonusService(row.service) || !isInRecalcRange(row, range)) continue;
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
