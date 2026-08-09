// src/domain/schedule/workCalculation.ts
// 근무 계산 엔진 — 가산 수당, 휴게시간 공제, 날짜 분할

const BREAK_SERVICES = new Set(["돌봄코치", "일용근로"]);
const NO_BONUS_SERVICES = new Set(["시니어", "주간활동", "데이케어"]);
// 활동지원·자부담: 휴게 공제 없음 + 가산 일 4h 캡 (바우처 시간/수당 계산 동일)
// 캡은 "같은 대상자·같은 날짜(근무 시작일)"의 두 서비스 합산 기준이며,
// 활동지원이 우선 인정되고 자부담은 잔여 한도만 인정된다.
const TYPE_A_SERVICES = new Set(["활동지원", "자부담"]);
export const TYPE_A_DAILY_BONUS_CAP_MINUTES = 4 * 60;

/** 가산 일 4h 캡을 공유하는 서비스(활동지원·자부담)인지 */
export function isTypeABonusService(service: string): boolean {
  return TYPE_A_SERVICES.has(service);
}
const LTC_SERVICES = new Set(["방문요양", "데이케어", "방문목욕"]); // 일요일 0.3x
// ⚠️ 이 집합은 calcWork의 effectiveMinutes 산출(저장·정산값)에도 쓰인다. 표시만 바꾸려면
// 아래 CALENDAR_HALF_HOUR_DISPLAY_SERVICES를 수정할 것.
const HALF_HOUR_ROUNDING_SERVICES = new Set(["활동지원"]);

// 달력 카드 "표시" 전용 30분 격자. 자부담은 활동지원과 같은 격자로 읽히길 원해 함께 넣는다.
// 저장값에는 영향이 없다(calcWork는 HALF_HOUR_ROUNDING_SERVICES만 본다).
const CALENDAR_HALF_HOUR_DISPLAY_SERVICES = new Set(["활동지원", "자부담"]);

export function roundMinutesToHalfHour(minutes: number): number {
  return Math.round(minutes / 30) * 30;
}

/**
 * 달력 카드 표시용 시간. 저장·정산에 쓰이는 계산값(effectiveHours)은 바꾸지 않는다.
 * - 활동지원·자부담: 30분 단위 반올림
 * - 그 외: 소수점 1자리 반올림
 *
 * 반올림 규칙이 없는 서비스가 원값을 그대로 돌려주던 탓에 카드에
 * `0.9166666666666666h`가 노출됐다. 기본값을 1자리로 둬서 다른 표시 경로
 * (fmtH·summaryShared.fmt)와 자릿수를 맞춘다.
 */
export function getCalendarDisplayHours(service: string, hours: number): number {
  if (!CALENDAR_HALF_HOUR_DISPLAY_SERVICES.has(service)) return roundHoursToOneDecimal(hours);
  return roundMinutesToHalfHour(Math.round(hours * 60)) / 60;
}

/**
 * 달력 카드 표시용 가산 시간. 가산은 근로시간이 아닌 파생 수치라 서비스별 30분 규칙을
 * 따르지 않고 항상 소수점 1자리로 표시한다(현황 패널·인쇄 머리글과 동일 자릿수).
 */
export function getCalendarDisplayBonusHours(bonusHours: number): number {
  return roundHoursToOneDecimal(bonusHours);
}

function roundHoursToOneDecimal(hours: number): number {
  return Math.round(hours * 10) / 10;
}

// ── 내부 헬퍼 ──────────────────────────────────────────────────────────────

function toMin(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

/** 분 → "Xh" 또는 "X.Yh" (소수점 1자리) */
export function fmtH(min: number): string {
  const h = Math.round(min * 10 / 60) / 10;
  return h % 1 === 0 ? `${h}h` : `${h.toFixed(1)}h`;
}

function nextDayStr(date: string): string {
  const [y, mo, d] = date.split("-").map(Number);
  const dt = new Date(y, mo - 1, d + 1);
  return [
    dt.getFullYear(),
    String(dt.getMonth() + 1).padStart(2, "0"),
    String(dt.getDate()).padStart(2, "0"),
  ].join("-");
}

export function isSundayDate(date: string): boolean {
  const [y, mo, d] = date.split("-").map(Number);
  return new Date(y, mo - 1, d).getDay() === 0;
}

/**
 * 방문요양 요양급여 금액 가산 배수 (일요일 1.3, 공휴일 1.5, 그 외 1).
 * 데이케어·방문목욕·야간은 금액 가산 대상이 아니다. 공휴일이 우선한다.
 * 시작일(date) 기준으로 판정한다(금액·건수의 시작일 귀속 관행과 동일).
 */
export function ltcVisitSurchargeFactor(
  service: string,
  date: string,
  holidaySet: Set<string>,
): number {
  if (service !== "방문요양") return 1;
  if (holidaySet.has(date)) return 1.5; // 공휴일 우선
  if (isSundayDate(date)) return 1.3;
  return 1;
}

/** 두 구간의 겹침 길이 */
function overlap(a: number, b: number, c: number, d: number): number {
  return Math.max(0, Math.min(b, d) - Math.max(a, c));
}

/** 야간 구간(22:00-24:00, 00:00-06:00) 내 분 수 */
function calcNightMinutes(startMin: number, endMin: number): number {
  return overlap(startMin, endMin, 1320, 1440) + overlap(startMin, endMin, 0, 360);
}

// ── 휴게시간 공제 ──────────────────────────────────────────────────────────

/**
 * 근로기준법 제54조 — 4시간마다 30분 휴게
 * 휴게 시간 자체가 raw에 포함되므로 한 단위 = 4h 근무 + 0.5h 휴게 = 4.5h(270분).
 * n번째 휴게는 span이 (270n − 30)분에 도달하면 발생하므로
 *   count = floor((raw + 30) / 270), 공제 = 30분 × count.
 * 상한 없이 비례하므로 13h 이상 장시간 근무도 4h마다 30분씩 계속 공제된다
 *   (예: 4h→30, 8.5h→60, 13h→90, 17.5h→120, 22h→150, 24h→150분).
 *
 * BREAK_SERVICES(돌봄코치, 일용근로)에만 적용
 * (자부담은 활동지원과 동일하게 휴게 공제 없음 — 바우처 시간 계산)
 */
export function calcBreakMinutes(rawMin: number, service: string): number {
  if (!BREAK_SERVICES.has(service)) return 0;
  if (rawMin < 4 * 60) return 0; // < 4h → 휴게 없음
  return 30 * Math.floor((rawMin + 30) / 270);
}

// ── 날짜 분할 ──────────────────────────────────────────────────────────────

interface DaySegment {
  date: string;
  startMin: number; // 0–1440
  endMin: number;   // 0–1440 (1440 = 익일 00:00)
  rawMin: number;
}

function splitAtMidnight(
  date: string,
  startTime: string,
  endTime: string,
  isOvernightEnd: boolean,
): DaySegment[] {
  const startMin = toMin(startTime);
  const endMin = toMin(endTime);

  if (!isOvernightEnd) {
    return [{ date, startMin, endMin, rawMin: Math.max(0, endMin - startMin) }];
  }

  const segs: DaySegment[] = [];
  const seg1Raw = 1440 - startMin;
  if (seg1Raw > 0) segs.push({ date, startMin, endMin: 1440, rawMin: seg1Raw });
  const seg2Raw = endMin;
  if (seg2Raw > 0) segs.push({ date: nextDayStr(date), startMin: 0, endMin, rawMin: seg2Raw });
  return segs;
}

// ── 세그먼트별 가산 분 계산 ─────────────────────────────────────────────────

function calcSegmentBonusMinutes(
  seg: DaySegment,
  service: string,
  holidaySet: Set<string>,
  effectiveSegMin: number,
): number {
  if (NO_BONUS_SERVICES.has(service)) return 0;

  const nightMin = calcNightMinutes(seg.startMin, seg.endMin);
  const isHol = holidaySet.has(seg.date);
  const isSun = isSundayDate(seg.date);

  // 활동지원·자부담(바우처): 야간 가산과 휴일(공휴일·일요일) 가산을 겹쳐서 인정하지 않는다.
  // 휴일이면 근무 전체가 0.5x 가산이고 그 안의 야간분에 야간 가산을 추가로 더하지 않는다.
  // (예: 일요일 00:00~07:00 → 7h*0.5 = 3.5h. 야간 3h를 합산하지 않음)
  // 평일 야간은 종전대로 야간 가산 0.5x를 그대로 인정한다.
  if (TYPE_A_SERVICES.has(service)) {
    if (isHol || isSun) return effectiveSegMin * 0.5;
    // 활동지원(반올림 대상)은 평일 야간 가산도 야간 분을 0.5h 단위로 반올림해
    // 기본시간과 동일하게 깔끔한 0.25h 배수로 인정한다.
    const nightBase = HALF_HOUR_ROUNDING_SERVICES.has(service)
      ? roundMinutesToHalfHour(nightMin)
      : nightMin;
    return nightBase * 0.5;
  }

  // 그 외 서비스(근로기준법 임금 가산): 야간 가산 + 휴일/일요일 가산을 합산한다.
  // 야간 가산: 0.5x
  let bonusMin = nightMin * 0.5;

  // 공휴일·일요일 가산은 휴게시간을 뺀 실근로 시간(effectiveSegMin) 기준으로 계산한다.
  // 휴게는 무급이라 가산 대상이 아니다. (예: 돌봄코치 공휴일 10:00~22:00 →
  // raw 12h - 휴게 1h = 실근로 11h → 가산 11h*0.5 = 5.5h)
  if (isHol) {
    // 공휴일 가산: 전체 시간 0.5x
    bonusMin += effectiveSegMin * 0.5;
  } else if (isSun) {
    // 일요일 가산: 장기요양 3종은 0.3x, 나머지는 0.5x
    bonusMin += effectiveSegMin * (LTC_SERVICES.has(service) ? 0.3 : 0.5);
  }

  return bonusMin;
}

interface SegmentBonus {
  date: string;    // 이 세그먼트가 귀속되는 달력일
  startMin: number;
  bonusMin: number;
}

/** 세그먼트별 가산 분 (자정 넘김이면 시작일·익일 두 세그먼트로 분리) */
function calcSegmentBonuses(input: WorkCalcInput, holidaySet: Set<string>): SegmentBonus[] {
  const segs = splitAtMidnight(input.date, input.startTime, input.endTime, input.isOvernightEnd);
  const totalRaw = segs.reduce((s, seg) => s + seg.rawMin, 0);
  // 휴게 공제는 근무 전체(raw 합계) 기준으로 산정된 뒤, 휴일 가산 계산을 위해
  // 세그먼트별 raw 비율로 안분한다(단일 세그먼트면 그대로 raw - 휴게).
  const breakMin = calcBreakMinutes(totalRaw, input.service);
  const roundBonusBase = HALF_HOUR_ROUNDING_SERVICES.has(input.service);
  return segs.map((seg) => {
    const rawEffectiveSegMin = totalRaw > 0
      ? seg.rawMin - breakMin * (seg.rawMin / totalRaw)
      : 0;
    // 활동지원은 기본시간을 0.5h 단위로 반올림하므로(calcWork), 휴일/일요일 가산도
    // 같은 반올림된 실근무 기준으로 계산해 가산이 기본시간과 정합되게 한다.
    // (예: 16:50~17:10 = 20분 → 반올림 30분 → 공휴일 가산 30분*0.5 = 0.25h)
    const effectiveSegMin = roundBonusBase
      ? roundMinutesToHalfHour(rawEffectiveSegMin)
      : rawEffectiveSegMin;
    return {
      date: seg.date,
      startMin: seg.startMin,
      bonusMin: calcSegmentBonusMinutes(seg, input.service, holidaySet, effectiveSegMin),
    };
  });
}

/**
 * 자정 전·후 각 날짜에서 발생한 캡 적용 전 가산 분.
 * 월 경계 귀속은 저장된 최종 가산 합계를 이 비중으로 안분하므로, 일 4h 캡이나
 * 같은 날 형제 근무 재배분으로 총합이 줄어도 월별 합은 저장값과 일치한다.
 */
export function getBonusMinutesByDate(
  input: WorkCalcInput,
  holidaySet: Set<string>,
): Array<{ date: string; bonusMinutes: number }> {
  return calcSegmentBonuses(input, holidaySet).map((segment) => ({
    date: segment.date,
    bonusMinutes: segment.bonusMin,
  }));
}

/** 캡 적용 전 가산 분 합계 (자정 넘김이면 두 세그먼트 합산) */
function calcUncappedBonusMinutes(input: WorkCalcInput, holidaySet: Set<string>): number {
  return calcSegmentBonuses(input, holidaySet).reduce((s, seg) => s + seg.bonusMin, 0);
}

/**
 * TYPE_A 가산 분에 일 4h 캡을 적용한다.
 * - 기본(splitBonusAtMidnight=false): 근무 전체(자정 넘김이면 두 세그먼트 합산)를
 *   시작일 기준 한 덩어리로 보고 4h까지만 인정 → 자정 넘김 야간은 시작일에 귀속.
 * - splitBonusAtMidnight=true: 자정을 기준으로 세그먼트를 각자의 달력일에 귀속시켜
 *   날짜별로 4h 캡을 따로 적용 → 예) 토 10:00~일 07:00 활동지원은
 *   토요일 야간 1h + 일요일 3.5h = 4.5h(각 날짜 4h 이내라 그대로 인정).
 */
function capTypeABonusMinutes(input: WorkCalcInput, holidaySet: Set<string>): number {
  const segments = calcSegmentBonuses(input, holidaySet);
  if (!input.splitBonusAtMidnight) {
    const total = segments.reduce((s, seg) => s + seg.bonusMin, 0);
    return Math.min(total, TYPE_A_DAILY_BONUS_CAP_MINUTES);
  }
  const byDate = new Map<string, number>();
  for (const seg of segments) {
    byDate.set(seg.date, (byDate.get(seg.date) ?? 0) + seg.bonusMin);
  }
  return [...byDate.values()].reduce(
    (s, dayBonus) => s + Math.min(dayBonus, TYPE_A_DAILY_BONUS_CAP_MINUTES),
    0,
  );
}

function buildWorkLabel(effectiveMinutes: number, bonusMinutes: number, service: string): string {
  const hasBonus = bonusMinutes > 0 && !NO_BONUS_SERVICES.has(service);
  return hasBonus
    ? `기본 ${fmtH(effectiveMinutes)} + 가산 ${fmtH(bonusMinutes)} = 총 ${fmtH(effectiveMinutes + bonusMinutes)}`
    : fmtH(effectiveMinutes);
}

// ── 공개 인터페이스 ────────────────────────────────────────────────────────

export interface WorkCalcInput {
  date: string;
  startTime: string;
  endTime: string;
  service: string;
  isOvernightEnd: boolean;
  // 활동지원·자부담 가산 일 4h 캡을 자정 기준으로 날짜별 분할 적용할지 여부.
  // 이 대상자(Client.splitBonusAtMidnight)만 켜며, 달력 카드는 쪼개지 않고
  // 계산만 시작일/익일로 나눠 각 날짜 4h 캡을 따로 적용한다. (기본 false = 종전 동작)
  splitBonusAtMidnight?: boolean;
}

export interface WorkCalcResult {
  rawMinutes: number;
  breakMinutes: number;
  effectiveMinutes: number; // rawMinutes - breakMinutes
  bonusMinutes: number;
  totalMinutes: number;     // effectiveMinutes + bonusMinutes
  effectiveHours: number;
  bonusHours: number;
  totalHours: number;
  label: string;            // "기본 8h + 가산 1h = 총 9h" 또는 "8h"
}

export function calcWork(input: WorkCalcInput, holidaySet: Set<string>): WorkCalcResult {
  const segs = splitAtMidnight(
    input.date, input.startTime, input.endTime, input.isOvernightEnd,
  );

  const rawMinutes = segs.reduce((s, seg) => s + seg.rawMin, 0);
  const breakMinutes = calcBreakMinutes(rawMinutes, input.service);
  const unroundedEffectiveMinutes = rawMinutes - breakMinutes;
  const effectiveMinutes = HALF_HOUR_ROUNDING_SERVICES.has(input.service)
    ? roundMinutesToHalfHour(unroundedEffectiveMinutes)
    : unroundedEffectiveMinutes;

  const bonusMinutes = TYPE_A_SERVICES.has(input.service)
    ? capTypeABonusMinutes(input, holidaySet)
    : calcUncappedBonusMinutes(input, holidaySet);

  const totalMinutes = effectiveMinutes + bonusMinutes;

  return {
    rawMinutes,
    breakMinutes,
    effectiveMinutes,
    bonusMinutes,
    totalMinutes,
    effectiveHours: effectiveMinutes / 60,
    bonusHours: bonusMinutes / 60,
    totalHours: totalMinutes / 60,
    label: buildWorkLabel(effectiveMinutes, bonusMinutes, input.service),
  };
}

// ── 활동지원·자부담 가산 일 한도 공유 배분 ─────────────────────────────────

export interface TypeADayBonusSchedule {
  id: string;
  workerId: string;
  date: string;          // 근무 시작일 — 이 날짜 기준으로 일 한도를 공유한다
  startTime: string;
  endTime: string;
  isOvernightEnd?: boolean;
  service: string;
  // 대상자(Client.splitBonusAtMidnight)가 켜져 있으면 자정 넘김 근무의 가산을
  // 시작일/익일 세그먼트로 나눠 각 달력일 4h 캡에 따로 배분한다. (기본 false)
  splitBonusAtMidnight?: boolean;
}

/**
 * 활동지원·자부담 가산의 일 4h 캡을 "같은 근무자 + 같은 날짜(근무 시작일)" 단위로
 * 합산 적용해 근무별 인정 가산 분을 배분한다. 즉 한 활동지원사가 하루에 인정받는
 * 가산은 담당 대상자가 여럿이어도 합산해 4h까지다(근무자가 다르면 각자 별도 4h).
 *
 * 배분 우선순위: 활동지원 → 자부담 (활동지원에서 이미 인정된 만큼 자부담 한도가 줄어든다).
 * 같은 서비스끼리는 시작 시각 순(동시각이면 id 순)으로 잔여 한도를 소진한다.
 * TYPE_A 외 서비스는 무시하며 반환 Map에 포함하지 않는다.
 *
 * @returns scheduleId → 인정 가산 분(minutes)
 */
export function allocateTypeADayBonusMinutes(
  schedules: TypeADayBonusSchedule[],
  holidaySet: Set<string>,
): Map<string, number> {
  // 근무별 가산을 "배분 단위(unit)"로 펼친다.
  // - 기본 근무: 근무 전체 가산을 시작일 그룹에 한 단위로 넣는다(자정 넘김 야간 포함).
  // - splitBonusAtMidnight 근무: 자정 넘김 세그먼트를 각자의 달력일 그룹에 따로 넣어
  //   날짜별로 4h 캡을 공유한다(한 scheduleId가 두 그룹에 걸칠 수 있다).
  interface BonusUnit {
    scheduleId: string;
    service: string;
    startMin: number;
    uncappedMin: number;
  }
  const groups = new Map<string, BonusUnit[]>();
  const pushUnit = (groupKey: string, unit: BonusUnit) => {
    const group = groups.get(groupKey);
    if (group) group.push(unit);
    else groups.set(groupKey, [unit]);
  };

  for (const schedule of schedules) {
    if (!TYPE_A_SERVICES.has(schedule.service)) continue;
    const segments = calcSegmentBonuses({
      date: schedule.date,
      startTime: schedule.startTime,
      endTime: schedule.endTime,
      service: schedule.service,
      isOvernightEnd: schedule.isOvernightEnd ?? false,
    }, holidaySet);

    if (schedule.splitBonusAtMidnight) {
      for (const seg of segments) {
        if (seg.bonusMin <= 0) continue;
        pushUnit(`${schedule.workerId}|${seg.date}`, {
          scheduleId: schedule.id,
          service: schedule.service,
          startMin: seg.startMin,
          uncappedMin: seg.bonusMin,
        });
      }
    } else {
      pushUnit(`${schedule.workerId}|${schedule.date}`, {
        scheduleId: schedule.id,
        service: schedule.service,
        startMin: toMin(schedule.startTime),
        uncappedMin: segments.reduce((s, seg) => s + seg.bonusMin, 0),
      });
    }
  }

  const allocated = new Map<string, number>();
  for (const group of groups.values()) {
    group.sort((a, b) => {
      const priorityA = a.service === "자부담" ? 1 : 0;
      const priorityB = b.service === "자부담" ? 1 : 0;
      if (priorityA !== priorityB) return priorityA - priorityB;
      if (a.startMin !== b.startMin) return a.startMin - b.startMin;
      return a.scheduleId.localeCompare(b.scheduleId);
    });

    let remaining = TYPE_A_DAILY_BONUS_CAP_MINUTES;
    for (const unit of group) {
      const minutes = Math.min(unit.uncappedMin, remaining);
      // 한 scheduleId가 여러 그룹(날짜)에 걸치면 각 그룹 인정분을 합산한다.
      allocated.set(unit.scheduleId, (allocated.get(unit.scheduleId) ?? 0) + minutes);
      remaining -= minutes;
    }
  }
  return allocated;
}

/**
 * calcWork 결과에 "같은 근무자·같은 날짜"의 다른 활동지원·자부담 근무까지 고려한
 * 일 한도 공유 배분을 반영한다. TYPE_A 외 서비스면 원본 결과를 그대로 반환한다.
 * target.id가 있으면 sameDaySchedules에서 자기 자신을 제외한다(수정 미리보기용).
 */
export function applyTypeADayBonusContext(
  result: WorkCalcResult,
  target: Omit<TypeADayBonusSchedule, "id"> & { id?: string },
  sameDaySchedules: TypeADayBonusSchedule[],
  holidaySet: Set<string>,
): WorkCalcResult {
  if (!TYPE_A_SERVICES.has(target.service)) return result;

  const targetId = target.id ?? "__bonus-context-target__";
  const allocation = allocateTypeADayBonusMinutes([
    ...sameDaySchedules.filter((schedule) => schedule.id !== targetId),
    { ...target, id: targetId },
  ], holidaySet);

  const bonusMinutes = allocation.get(targetId) ?? 0;
  if (bonusMinutes === result.bonusMinutes) return result;

  const totalMinutes = result.effectiveMinutes + bonusMinutes;
  return {
    ...result,
    bonusMinutes,
    totalMinutes,
    bonusHours: bonusMinutes / 60,
    totalHours: totalMinutes / 60,
    label: buildWorkLabel(result.effectiveMinutes, bonusMinutes, target.service),
  };
}

// ── 일일·주간 한도 체크 ────────────────────────────────────────────────────

/** 서비스별 일일 최대 근무 시간 (undefined = 제한 없음) */
export function getDailyLimitHours(service: string): number | undefined {
  if (service === "활동지원") return 12;
  if (LTC_SERVICES.has(service)) return 8;
  if (service === "시니어") return 3;
  return undefined;
}

/** 시니어의 경우 하드 리밋(저장 불가), 나머지는 경고 */
export function isDailyLimitHard(service: string): boolean {
  return service === "시니어";
}

// ── 시니어 회차 계산 ────────────────────────────────────────────────────────

import type { Schedule } from "@/types";

/**
 * 시니어 서비스 월 회차 계산
 * 해당 월·해당 대상자의 시니어 일정 건수를 모두 합산한다.
 * (실제 근무 기록 + isPublicHolidaySession=true 인 공휴일 자동 카운트 포함.
 *  요일 구분 없이 한 건당 1회차로 집계하며, 회차 한도(시니어SessionLimit)는
 *  소프트 경고 용도로만 사용된다.)
 */
export function getSeniorSessionCount(
  clientId: string,
  year: number,
  month: number,
  schedules: Schedule[],
): number {
  const monthPrefix = `${year}-${String(month).padStart(2, "0")}-`;

  return schedules.filter((s) => {
    if (s.clientId !== clientId || s.service !== "시니어" || !s.date.startsWith(monthPrefix)) {
      return false;
    }
    // 실제 근무 또는 공휴일 자동 포함
    return true;
  }).length;
}

/**
 * 시니어 평일(월~금) 공휴일 자동 카운트.
 * 시니어는 공휴일에 근무하지 않으므로, 그 달의 평일 공휴일 중 해당 대상자에게
 * 시니어 일정이 없는 날의 수를 반환한다. 호출부는 이 수만큼 배정(한도)을 차감해
 * "근무를 넣지 않아도 공휴일이 회차를 소진한 것"으로 표시한다.
 * (토·일 공휴일은 시니어 근무일이 아니므로 제외한다.)
 */
export function getSeniorHolidayAutoCount(
  clientId: string,
  year: number,
  month: number,
  schedules: Schedule[],
  holidaySet: Set<string>,
): number {
  const monthPrefix = `${year}-${String(month).padStart(2, "0")}-`;
  const seniorDates = new Set(
    schedules
      .filter((s) => s.clientId === clientId && s.service === "시니어" && s.date.startsWith(monthPrefix))
      .map((s) => s.date),
  );

  let count = 0;
  for (const date of holidaySet) {
    if (!date.startsWith(monthPrefix)) continue;
    const [y, mo, d] = date.split("-").map(Number);
    const weekday = new Date(y, mo - 1, d).getDay(); // 0=일 … 6=토, 1~5 = 월~금
    if (weekday < 1 || weekday > 5) continue;
    if (seniorDates.has(date)) continue; // 이미 근무가 있는 공휴일은 실적으로 이미 집계됨
    count += 1;
  }
  return count;
}
