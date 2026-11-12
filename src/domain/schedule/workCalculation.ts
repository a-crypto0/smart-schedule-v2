// src/domain/schedule/workCalculation.ts
// 근무 계산 엔진 — 가산 수당, 휴게시간 공제, 날짜 분할
// 시간 산수(파싱·겹침·야간대·자정 분할)는 timeMath가 담당한다.
import {
  allowsConcurrentClients,
  getDailyLimitHours,
  hasBreakDeduction,
  hasLtcAmountSurcharge,
  hasNoBonus,
  isDailyLimitHard,
  isTypeABonusService,
  statutorySundayFactor,
  usesHalfHourRounding,
} from "@/domain/service/serviceRegistry";
import { isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import {
  isSundayDate,
  nightMinutes,
  resolveBreakWindow,
  splitAtMidnight,
  toMinutes,
  MINUTES_PER_DAY,
  type BreakWindow,
  type TimeSegment,
} from "@/domain/schedule/timeMath";

// 서비스별 능력(휴게 공제·가산 방식·30분 격자·일요일 배수·일일 한도)은
// `domain/service/serviceRegistry`의 표 하나가 정한다. 예전에는 이 파일 머리에
// 다섯 개의 Set이 있었고, 그중 "일요일 0.3배"는 데이케어를 포함했지만 데이케어가
// "가산 없음"에도 들어 있어 **한 번도 적용되지 않는 죽은 규칙**이었다.

// 활동지원·자부담: 휴게 공제 없음 + 가산 일 4h 캡 (바우처 시간/수당 계산 동일)
// 캡은 "같은 **근무자**·같은 날짜(근무 시작일)"의 두 서비스 합산 기준이며,
// 활동지원이 우선 인정되고 자부담은 잔여 한도만 인정된다.
export const TYPE_A_DAILY_BONUS_CAP_MINUTES = 4 * 60;

export { isTypeABonusService };

export function roundMinutesToHalfHour(minutes: number): number {
  return Math.round(minutes / 30) * 30;
}

/**
 * 달력 카드 표시용 시간.
 * - 활동지원·자부담: 30분 단위 반올림. 저장값도 같은 격자라 보통은 값이 그대로지만,
 *   자부담 규칙이 바뀌기 전에 저장된 근무(마이그레이션 미실행분)는 여기서 격자에 맞춘다.
 * - 그 외: 소수점 1자리 반올림
 *
 * 반올림 규칙이 없는 서비스가 원값을 그대로 돌려주던 탓에 카드에
 * `0.9166666666666666h`가 노출됐다. 기본값을 1자리로 둬서 다른 표시 경로
 * (fmtH·summaryShared.fmt)와 자릿수를 맞춘다.
 */
export function getCalendarDisplayHours(service: string, hours: number): number {
  if (!usesHalfHourRounding(service)) return roundHoursToOneDecimal(hours);
  return roundMinutesToHalfHour(Math.round(hours * 60)) / 60;
}

/**
 * 달력 카드 표시용 가산 시간. 가산은 근로시간이 아닌 파생 수치라 서비스별 30분 규칙을
 * 따르지 않고 항상 소수점 1자리로 표시한다(현황 패널·인쇄 머리글과 동일 자릿수).
 */
export function getCalendarDisplayBonusHours(bonusHours: number): number {
  return roundHoursToOneDecimal(bonusHours);
}

export function roundHoursToOneDecimal(hours: number): number {
  return Math.round(hours * 10) / 10;
}

// ── 내부 헬퍼 ──────────────────────────────────────────────────────────────

/** 분 → "Xh" 또는 "X.Yh" (소수점 1자리) */
export function fmtH(min: number): string {
  const h = Math.round(min * 10 / 60) / 10;
  return h % 1 === 0 ? `${h}h` : `${h.toFixed(1)}h`;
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
  if (!hasLtcAmountSurcharge(service)) return 1;
  if (holidaySet.has(date)) return 1.5; // 공휴일 우선
  if (isSundayDate(date)) return 1.3;
  return 1;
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
  if (!hasBreakDeduction(service)) return 0;
  if (rawMin < 4 * 60) return 0; // < 4h → 휴게 없음
  return 30 * Math.floor((rawMin + 30) / 270);
}

/** 휴게 시각을 받는 최소 필드 — 근무 문서·쓰기 입력·계산 입력이 모두 이 모양을 가진다. */
export interface BreakTimeFields {
  date: string;
  startTime: string;
  endTime: string;
  service: string;
  isOvernightEnd?: boolean;
  breakStart?: string;
  breakEnd?: string;
}

/**
 * "휴게시간 추가"로 적은 휴게 구간. 휴게 공제 서비스(돌봄코치·일용근로)에서 두 시각이 모두 있고
 * 근무 안에 있을 때만 구간을 돌려준다. 그 밖에는 null — 종전처럼 법정 휴게만 시간으로 뺀다.
 */
export function designatedBreakWindow(input: BreakTimeFields): BreakWindow | null {
  if (!hasBreakDeduction(input.service) || !input.breakStart || !input.breakEnd) return null;
  return resolveBreakWindow(input.startTime, input.endTime, input.isOvernightEnd ?? false, input.breakStart, input.breakEnd);
}

/**
 * 기존 근무의 지정 휴게를 새 근무 입력에 옮겨 싣는다 — 다시 저장·복사하는 모든 경로가 쓴다.
 *
 * ⚠️ 서버는 근무 문서를 통째로 다시 쓰므로, 휴게 시각을 빠뜨리고 저장하면 **휴게가 조용히
 * 사라지고 실근무가 늘어난다**(2인 동시 지원과 달리 거부되지도 않는다). 그래서 이동·실행 취소·
 * 복사처럼 시각을 그대로 두는 경로는 늘 싣고, 시각이나 서비스를 바꾸는 경로(일괄 수정·바우처
 * 전환·AI 조정)는 휴게가 새 근무 안에 여전히 들어갈 때만 싣는다(아니면 빈 객체 → 법정 휴게만).
 */
export function carryBreak(
  source: { breakStart?: string; breakEnd?: string },
  next: Omit<BreakTimeFields, "breakStart" | "breakEnd">,
): { breakStart?: string; breakEnd?: string } {
  if (!source.breakStart || !source.breakEnd) return {};
  const fields = { breakStart: source.breakStart, breakEnd: source.breakEnd };
  return designatedBreakWindow({ ...next, ...fields }) ? fields : {};
}

/**
 * 근무 1건의 휴게 분.
 * - 지정 휴게가 없으면 법정 휴게(4시간마다 30분).
 * - 지정 휴게가 있으면 그 길이 — 단 법정보다 짧게 적으면 법정 휴게로 맞춘다(법정 미만 휴게는 없다).
 */
export function calcShiftBreakMinutes(rawMin: number, input: BreakTimeFields): number {
  const statutory = calcBreakMinutes(rawMin, input.service);
  const window = designatedBreakWindow(input);
  return window ? Math.max(statutory, window.endMin - window.startMin) : statutory;
}

/** 자정 분할 구간 하나의 근무 분 — 가산·급여가 같은 값을 쓴다. */
export interface SegmentWork extends TimeSegment {
  /** 휴게를 뺀 실근로 분 */
  effectiveMinutes: number;
  /** 야간대(22~06)의 분 — 지정 휴게가 야간대에 있으면 그만큼 빠진다 */
  nightMinutes: number;
}

/**
 * 근무를 자정으로 나누고 구간마다 실근로·야간 분을 낸다.
 *
 * 휴게 배치:
 * - 지정 휴게는 **적은 시각 그대로** 해당 구간에서 뺀다(야간대에 있으면 야간에서도 뺀다).
 *   엑셀 양식의 K7(21:00~익06:00, 휴게 2시간 → 실근무 7·야간 6)이 이 규칙이다.
 * - 시각이 없는 휴게(법정 휴게, 또는 지정 휴게가 법정보다 짧을 때의 모자란 몫)는 종전처럼
 *   구간 원시 분 비율로 안분하고 야간에서는 빼지 않는다.
 */
export function splitShiftWork(input: BreakTimeFields): SegmentWork[] {
  const segs = splitAtMidnight(input.date, input.startTime, input.endTime, input.isOvernightEnd ?? false);
  const totalRaw = segs.reduce((s, seg) => s + seg.rawMinutes, 0);
  const window = designatedBreakWindow(input);
  const breakMin = calcShiftBreakMinutes(totalRaw, input);
  const placedTotal = window ? window.endMin - window.startMin : 0;
  const unplaced = Math.max(0, breakMin - placedTotal);
  const placedBySeg = segs.map((seg) => {
    // 구간의 절대 분 오프셋 — 익일 구간은 1440부터 시작한다.
    const offset = seg.date === input.date ? 0 : MINUTES_PER_DAY;
    const start = window ? Math.max(seg.startMin, window.startMin - offset) : 0;
    const end = window ? Math.min(seg.endMin, window.endMin - offset) : 0;
    return { start, end, minutes: end > start ? end - start : 0 };
  });
  // 시각 없는 몫은 **휴게가 아닌** 분 비율로 나눈다 — 이미 전부 휴게인 구간에 얹으면 그 구간이
  // 음수가 되고 다른 날 실근로가 부풀어 휴일 가산이 과다해진다(지정 휴게가 없으면 종전 raw 비율과 같다).
  const workTotal = totalRaw - placedTotal;
  return segs.map((seg, i) => {
    const placed = placedBySeg[i];
    const share = workTotal > 0 ? (seg.rawMinutes - placed.minutes) / workTotal : (totalRaw > 0 ? seg.rawMinutes / totalRaw : 0);
    return {
      ...seg,
      effectiveMinutes: seg.rawMinutes - placed.minutes - unplaced * share,
      nightMinutes: nightMinutes(seg.startMin, seg.endMin) - (placed.minutes > 0 ? nightMinutes(placed.start, placed.end) : 0),
    };
  });
}

// ── 세그먼트별 가산 분 계산 ─────────────────────────────────────────────────

function calcSegmentBonusMinutes(
  seg: SegmentWork,
  service: string,
  holidaySet: Set<string>,
  effectiveSegMin: number,
): number {
  if (hasNoBonus(service)) return 0;

  const nightMin = seg.nightMinutes;
  const isHol = holidaySet.has(seg.date);
  const isSun = isSundayDate(seg.date);

  // 활동지원·자부담(바우처): 야간 가산과 휴일(공휴일·일요일) 가산을 겹쳐서 인정하지 않는다.
  // 휴일이면 근무 전체가 0.5x 가산이고 그 안의 야간분에 야간 가산을 추가로 더하지 않는다.
  // (예: 일요일 00:00~07:00 → 7h*0.5 = 3.5h. 야간 3h를 합산하지 않음)
  // 평일 야간은 종전대로 야간 가산 0.5x를 그대로 인정한다.
  if (isTypeABonusService(service)) {
    if (isHol || isSun) return effectiveSegMin * 0.5;
    // 활동지원(반올림 대상)은 평일 야간 가산도 야간 분을 0.5h 단위로 반올림해
    // 기본시간과 동일하게 깔끔한 0.25h 배수로 인정한다.
    const nightBase = usesHalfHourRounding(service)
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
    // 표에 없는 서비스는 종전대로 0.5다 — statutorySundayFactor가 undefined를 준다.
    bonusMin += effectiveSegMin * (statutorySundayFactor(service) ?? 0.5);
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
  // 휴게 공제는 근무 전체(raw 합계) 기준으로 산정된 뒤, 휴일 가산 계산을 위해
  // 세그먼트별로 나눈다 — 지정 휴게는 적은 시각대로, 나머지는 raw 비율로(splitShiftWork).
  const segs = splitShiftWork(input);
  const totalRaw = segs.reduce((s, seg) => s + seg.rawMinutes, 0);
  const roundBonusBase = usesHalfHourRounding(input.service);
  return segs.map((seg) => {
    const rawEffectiveSegMin = totalRaw > 0 ? seg.effectiveMinutes : 0;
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
  const hasBonus = bonusMinutes > 0 && !hasNoBonus(service);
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
  /** "휴게시간 추가"로 적은 휴게 시각(돌봄코치·일용근로만 쓰인다). 둘 다 있어야 적용된다. */
  breakStart?: string;
  breakEnd?: string;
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

  const rawMinutes = segs.reduce((s, seg) => s + seg.rawMinutes, 0);
  const breakMinutes = calcShiftBreakMinutes(rawMinutes, input);
  const unroundedEffectiveMinutes = rawMinutes - breakMinutes;
  const effectiveMinutes = usesHalfHourRounding(input.service)
    ? roundMinutesToHalfHour(unroundedEffectiveMinutes)
    : unroundedEffectiveMinutes;

  const bonusMinutes = isTypeABonusService(input.service)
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
    if (!isTypeABonusService(schedule.service)) continue;
    // 미배정 근무는 근무자별 일 4시간 캡 그룹에서 제외한다.
    // 그룹에 없는 일정의 가산은 호출부가 calcWork 결과로 처리한다.
    if (isVacantWorkerId(schedule.workerId)) continue;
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
        startMin: toMinutes(schedule.startTime),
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

/** 미배정 근무는 근무자별 배분 대상이 아니므로 자체 계산 가산을 유지한다. */
export function allocatedOrUncappedTypeABonusMinutes(
  schedule: TypeADayBonusSchedule,
  allocation: ReadonlyMap<string, number>,
  holidaySet: Set<string>,
): number {
  const allocated = allocation.get(schedule.id);
  if (allocated !== undefined) return allocated; // 명시적인 0은 캡 소진 결과다.
  return isVacantWorkerId(schedule.workerId)
    ? calcWork({ ...schedule, isOvernightEnd: schedule.isOvernightEnd ?? false }, holidaySet).bonusMinutes
    : 0;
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
  if (!isTypeABonusService(target.service)) return result;

  const targetId = target.id ?? "__bonus-context-target__";
  const allocation = allocateTypeADayBonusMinutes([
    ...sameDaySchedules.filter((schedule) => schedule.id !== targetId),
    { ...target, id: targetId },
  ], holidaySet);

  const bonusMinutes = allocatedOrUncappedTypeABonusMinutes(
    { ...target, id: targetId }, allocation, holidaySet,
  );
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

/**
 * 서비스별 일일 최대 근무 시간 (undefined = 제한 없음)
 * 하드/소프트 구분은 `isDailyLimitHard` — 시니어만 저장을 막고 나머지는 경고다.
 * 둘 다 능력표가 정하므로 여기서는 그대로 내보낸다.
 */
export { getDailyLimitHours, isDailyLimitHard };

/** 일일 한도 합산 대상 판정에 필요한 최소 필드 */
export interface DailyLimitScopeInput {
  date: string;
  service: string;
  workerId: string;
  clientId: string;
}

/**
 * `candidate`가 `target`의 일일 한도에 함께 합산되는 근무인지.
 *
 * 같은 날·같은 서비스가 기본 조건이고, 나머지 한 축이 서비스 성격에 따라 갈린다:
 * - 방문형: **근무자** 기준. 한 사람이 하루에 몇 시간까지 일하느냐의 문제다.
 * - 기관형(주간활동·데이케어): **대상자** 기준. 한 인력이 여러 이용자를 동시에 담당하므로
 *   근무자로 합산하면 남의 이용시간까지 더해져 8시간을 늘 넘긴다. 이 한도는 원래
 *   이용자 1명의 하루 이용시간 제한이다.
 *
 * ⚠️ 호출 측에서 자기 자신(수정 대상 id)은 미리 제외하고 넘긴다.
 */
export function matchesDailyLimitScope(
  target: DailyLimitScopeInput,
  candidate: DailyLimitScopeInput,
): boolean {
  if (candidate.date !== target.date) return false;
  if (candidate.service !== target.service) return false;
  return allowsConcurrentClients(target.service)
    ? candidate.clientId === target.clientId
    : candidate.workerId === target.workerId;
}
