// src/domain/schedule/workCalculation.ts
// 근무 계산 핵심 — 휴게 공제, 세그먼트별 가산(바우처형·근로기준법), 근무 1건의 실근무·가산(calcWork).
// 시간 산수(파싱·겹침·야간대·자정 분할)는 timeMath가 담당한다. 여러 근무가 나눠 쓰는 활동지원·자부담 가산
// 일 4h 캡 배분은 `typeABonusAllocation`, 일일 한도 합산 축은 `dailyLimit`, 표시 자릿수·라벨은
// `workHoursDisplay`에 있다(B1-004에서 나눴다).
import {
  hasBreakDeduction,
  hasNoBonus,
  isTypeABonusService,
  statutorySundayFactor,
  UNLISTED_SERVICE_SUNDAY_FACTOR,
  usesHalfHourRounding,
} from "@/domain/service/serviceRegistry";
import { isSundayDate } from "@/domain/shared/dateHelpers";
import {
  nightMinutes,
  splitAtMidnight,
  type TimeSegment,
} from "@/domain/schedule/timeMath";
import { roundMinutesToHalfHour } from "@/domain/shared/rounding";
import { buildWorkLabel } from "@/domain/schedule/workHoursDisplay";

// 서비스별 능력(휴게 공제·가산 방식·30분 격자·일요일 배수·일일 한도)은
// `domain/service/serviceRegistry`의 표 하나가 정한다. 예전에는 이 파일 머리에
// 다섯 개의 Set이 있었고, 그중 "일요일 0.3배"는 데이케어를 포함했지만 데이케어가
// "가산 없음"에도 들어 있어 **한 번도 적용되지 않는 죽은 규칙**이었다.

// 활동지원·자부담: 휴게 공제 없음 + 가산 일 4h 캡 (바우처 시간/수당 계산 동일)
// 캡은 "같은 **근무자**·같은 날짜(근무 시작일)"의 두 서비스 합산 기준이며,
// 활동지원이 우선 인정되고 자부담은 잔여 한도만 인정된다. 근무 1건 안의 캡은 여기(calcWork),
// 같은 근무자·같은 날 여러 근무의 공유 배분은 `typeABonusAllocation`이 같은 값을 쓴다.
export const TYPE_A_DAILY_BONUS_CAP_MINUTES = 4 * 60;

// ── 휴게시간 공제 ──────────────────────────────────────────────────────────

/**
 * 근로기준법 제54조 — 4시간마다 30분 휴게
 * 휴게 시간 자체가 raw에 포함되므로 한 단위 = 4h 근무 + 0.5h 휴게 = 4.5h(270분).
 * n번째 휴게는 span이 (270n − 30)분에 도달하면 발생하므로
 *   count = floor((raw + 30) / 270), 공제 = 30분 × count.
 * 상한 없이 비례하므로 13h 이상 장시간 근무도 4h마다 30분씩 계속 공제된다
 *   (예: 4h→30, 8.5h→60, 13h→90, 17.5h→120, 22h→150, 24h→150분).
 *
 * 서비스 능력표의 breakDeduction이 켜진 서비스(`hasBreakDeduction` — 돌봄코치, 일용근로)에만 적용
 * (자부담은 활동지원과 동일하게 휴게 공제 없음 — 바우처 시간 계산)
 *
 * `startDate`(근무 시작일 YYYY-MM-DD)가 `FOUR_HOUR_BREAK_EXEMPT_FROM` 이후이고 raw가 **정확히** 4시간이면 0이다.
 */
export function calcBreakMinutes(rawMin: number, service: string, startDate: string): number {
  if (!hasBreakDeduction(service)) return 0;
  if (rawMin < FOUR_HOURS_MINUTES) return 0;
  if (rawMin === FOUR_HOURS_MINUTES && startDate >= FOUR_HOUR_BREAK_EXEMPT_FROM) return 0;
  return 30 * Math.floor((rawMin + 30) / 270);
}

const FOUR_HOURS_MINUTES = 4 * 60;

/**
 * 4시간 근로는 근로자가 동의하면 휴게를 주지 않아도 된다(법 변경) — 이날 이후 **시작한** 근무가 정확히 4시간이면 휴게 0.
 * 모든 인력이 동의한 것으로 본다(인력별 표시 없음 — 사용자 결정 2026-12-07 D6-12). 4시간 1분~8시간은 30분,
 * 8시간 30분은 1시간 그대로다. 자정 넘김 근무도 시작일로 판정한다.
 * 이날 전에 시작한 근무는 옛 값이라 `scripts/migrate-recalc-surcharge-break.ts` 재계산이 멱등이다.
 */
export const FOUR_HOUR_BREAK_EXEMPT_FROM = "2026-12-01";

// ── 세그먼트별 가산 분 계산 ─────────────────────────────────────────────────

/**
 * 근로기준법 임금 가산(statutory) 한 세그먼트 — 야간 가산과 휴일 가산을 **합산**하는 서비스의 두 항목.
 * - 야간: 야간대(22~06) 분 × 0.5
 * - 휴일: 휴게를 뺀 실근로(effectiveSegMin) × 0.5(공휴일) 또는 × 능력표 일요일 배수(장기요양 방문 0.3 / 그 외 0.5).
 *   휴게는 무급이라 가산 대상이 아니다(예: 돌봄코치 공휴일 10:00~22:00 → raw 12h − 휴게 1h = 11h → 가산 5.5h).
 * 급여(payroll)는 두 항목을 나눠 보이고, calcWork는 합을 쓴다 — 같은 식이라 둘이 갈라지지 않는다.
 */
function statutorySegmentPremium(
  seg: TimeSegment,
  service: string,
  holidaySet: Set<string>,
  effectiveSegMin: number,
): { night: number; holiday: number } {
  const night = nightMinutes(seg.startMin, seg.endMin) * 0.5;
  if (holidaySet.has(seg.date)) return { night, holiday: effectiveSegMin * 0.5 };
  // 표에 없는 서비스는 종전대로 0.5다 — statutorySundayFactor가 undefined를 준다.
  if (isSundayDate(seg.date)) {
    return { night, holiday: effectiveSegMin * (statutorySundayFactor(service) ?? UNLISTED_SERVICE_SUNDAY_FACTOR) };
  }
  return { night, holiday: 0 };
}

function calcSegmentBonusMinutes(
  seg: TimeSegment,
  service: string,
  holidaySet: Set<string>,
  effectiveSegMin: number,
): number {
  if (hasNoBonus(service)) return 0;

  // 활동지원·자부담(바우처): 야간 가산과 휴일(공휴일·일요일) 가산을 겹쳐서 인정하지 않는다.
  // 휴일이면 근무 전체가 0.5x 가산이고 그 안의 야간분에 야간 가산을 추가로 더하지 않는다.
  // (예: 일요일 00:00~07:00 → 7h*0.5 = 3.5h. 야간 3h를 합산하지 않음)
  // 평일 야간은 종전대로 야간 가산 0.5x를 그대로 인정한다.
  if (isTypeABonusService(service)) {
    if (holidaySet.has(seg.date) || isSundayDate(seg.date)) return effectiveSegMin * 0.5;
    // 활동지원(반올림 대상)은 평일 야간 가산도 야간 분을 0.5h 단위로 반올림해
    // 기본시간과 동일하게 깔끔한 0.25h 배수로 인정한다.
    const nightMin = nightMinutes(seg.startMin, seg.endMin);
    const nightBase = usesHalfHourRounding(service)
      ? roundMinutesToHalfHour(nightMin)
      : nightMin;
    return nightBase * 0.5;
  }

  // 그 외 서비스(근로기준법 임금 가산): 야간 가산 + 휴일/일요일 가산을 합산한다.
  const premium = statutorySegmentPremium(seg, service, holidaySet, effectiveSegMin);
  return premium.night + premium.holiday;
}

/**
 * 근무를 자정으로 나눈 세그먼트와 각 세그먼트의 실근로(분).
 * 휴게 공제는 근무 전체(raw 합계) 기준으로 산정된 뒤 세그먼트별 raw 비율로 안분한다(단일 세그먼트면 그대로 raw − 휴게).
 * 활동지원은 기본시간을 0.5h 단위로 반올림하므로(calcWork), 휴일/일요일 가산도 같은 반올림된 실근무 기준으로
 * 계산해 가산이 기본시간과 정합되게 한다(예: 16:50~17:10 = 20분 → 반올림 30분 → 공휴일 가산 30분*0.5 = 0.25h).
 */
function segmentsWithEffectiveMinutes(input: WorkCalcInput): Array<{ seg: TimeSegment; effectiveSegMin: number }> {
  const segs = splitAtMidnight(input.date, input.startTime, input.endTime, input.isOvernightEnd);
  const totalRaw = segs.reduce((s, seg) => s + seg.rawMinutes, 0);
  const breakMin = calcBreakMinutes(totalRaw, input.service, input.date);
  const roundBonusBase = usesHalfHourRounding(input.service);
  return segs.map((seg) => {
    const rawEffectiveSegMin = totalRaw > 0
      ? seg.rawMinutes - breakMin * (seg.rawMinutes / totalRaw)
      : 0;
    return { seg, effectiveSegMin: roundBonusBase ? roundMinutesToHalfHour(rawEffectiveSegMin) : rawEffectiveSegMin };
  });
}

interface SegmentBonus {
  date: string;    // 이 세그먼트가 귀속되는 달력일
  startMin: number;
  bonusMin: number;
}

/**
 * 세그먼트별 가산 분 (자정 넘김이면 시작일·익일 두 세그먼트로 분리).
 * 캡 적용 전 값이다 — 여러 근무의 일 4h 캡 배분(`typeABonusAllocation`)이 이것을 배분 단위로 쓴다.
 */
export function calcSegmentBonuses(input: WorkCalcInput, holidaySet: Set<string>): SegmentBonus[] {
  return segmentsWithEffectiveMinutes(input).map(({ seg, effectiveSegMin }) => ({
    date: seg.date,
    startMin: seg.startMin,
    bonusMin: calcSegmentBonusMinutes(seg, input.service, holidaySet, effectiveSegMin),
  }));
}

/** 급여 명세가 항목별로 보이는 근로기준법 가산 — 세그먼트(자정 분할)마다 야간·휴일 가산 분. */
interface StatutoryPremiumSegment {
  date: string;
  nightBonusMinutes: number;
  holidayBonusMinutes: number;
}

/**
 * 근로기준법 가산 서비스(능력표 `bonus: "statutory"` — 급여 대상 돌봄코치·일용근로 포함)의 세그먼트별 야간·휴일 가산 분.
 * 두 값의 합이 calcWork의 가산과 같다(같은 `statutorySegmentPremium`). 급여(payroll)가 이것으로 명세를 만든다 —
 * 예전에는 급여가 같은 식을 따로 구현하고 능력표(가산 없음·일요일 배수)를 보지 않았다(A2-039).
 * 가산 없는 서비스와 바우처형(활동지원·자부담 — 야간·휴일을 겹쳐 인정하지 않는다)은 0이다.
 */
export function getStatutoryPremiumSegments(
  input: WorkCalcInput,
  holidaySet: Set<string>,
): StatutoryPremiumSegment[] {
  const statutory = !hasNoBonus(input.service) && !isTypeABonusService(input.service);
  return segmentsWithEffectiveMinutes(input).map(({ seg, effectiveSegMin }) => {
    const premium = statutory
      ? statutorySegmentPremium(seg, input.service, holidaySet, effectiveSegMin)
      : { night: 0, holiday: 0 };
    return { date: seg.date, nightBonusMinutes: premium.night, holidayBonusMinutes: premium.holiday };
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

// ── 공개 인터페이스 ────────────────────────────────────────────────────────

interface WorkCalcInput {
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

  const rawMinutes = segs.reduce((s, seg) => s + seg.rawMinutes, 0);
  const breakMinutes = calcBreakMinutes(rawMinutes, input.service, input.date);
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
