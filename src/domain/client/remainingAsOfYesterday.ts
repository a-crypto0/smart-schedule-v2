// src/domain/client/remainingAsOfYesterday.ts
// 오늘 기준 잔액(`metric:voucher.remaining_as_of_yesterday_hours` — 설계 D6-11·E40)의 정본.
//
// 배정 − 어제까지 쓴 것. 오늘과 앞으로 잡힌 근무는 빼지 않는다 — "지금 남은 것"을 묻는 운영자의 물음에 답한다.
//   - 쓴 것 = 이달 1일 ~ 어제 날짜에 귀속되는 실근무 + 가산. 자정 넘김은 날짜별 몫으로 나눈다(오늘 0시 이후 몫은 빼고,
//     지난달 말일 밤에 시작한 근무의 1일 몫은 넣는다 — 월 귀속과 같은 `splitHoursByDate`).
//   - 배정은 현황 표의 배정과 같은 값이다: 활동지원은 `computeActivityLimitParts`(한도 + 이월 + 명절 추가),
//     시니어는 회차 한도 − 평일 공휴일 자동 차감(회), 나머지는 대상자의 서비스 한도.
//   - 장기요양은 시간이 아니라 원 — 요양급여(방문요양·데이케어·방문목욕) 합산 한도에서 시작일이 1일~어제인 방문의 금액을 뺀다.
//   - 돌봄코치는 월 한도 줄에 더해 연간 줄(1월 1일 ~ 어제)을 둔다 — 지난 달 사용량이 없으면 내지 않는다(현황 ⑦과 같다).
// 줄은 대상자 설정(서비스 한도·요양급여 한도)에서 나온다 — 이번 달 근무가 없는 바우처도 잔액이 있다.
// 잔액은 0에서 멈추지 않는다(음수 = 어제까지 이미 넘었다).
import type { Client, Schedule, UnitPrice } from "@/types";
import {
  countsSessions, hasAnnualLimit, isActivityVoucherService, LTC_VISIT_SERVICES, SERVICE_NAMES,
} from "@/domain/service/serviceRegistry";
import { computeActivityLimitParts } from "@/domain/client/activityLimit";
import { getSeniorSessionLimit } from "@/domain/client/clientLimits";
import { calcCareCoachUsedHoursForYear } from "@/domain/schedule/careCoachLimit";
import { getSeniorHolidayAutoCount } from "@/domain/schedule/seniorSessions";
import { buildMonthPrefix, getBonusHoursBetweenDates, getHoursBetweenDates } from "@/domain/schedule/monthlyAttribution";
import { ltcMonthlyLimitOf } from "@/domain/service/ltcMonthlyLimit";
import { ltcAmountOf } from "@/domain/service/voucherPricing";
import { round2 } from "@/domain/shared/rounding";

export type RemainingUnit = "h" | "회" | "원";

export interface RemainingAsOfYesterdayRow {
  /** 서비스 이름, 요양급여 합산은 `LTC_AMOUNT_KEY`, 돌봄코치 연간은 `${서비스}${ANNUAL_KEY_SUFFIX}` */
  key: string;
  label: string;
  unit: RemainingUnit;
  assigned: number;
  usedThroughYesterday: number;
  /** 배정 − 어제까지 사용. 0에서 멈추지 않는다(음수 = 넘음) */
  remaining: number;
}

export const LTC_AMOUNT_KEY = "요양급여";
export const ANNUAL_KEY_SUFFIX = " 연간";

export interface RemainingAsOfYesterdayInput {
  client: Client;
  /** 이번 달 근무(다른 대상자 근무가 섞여도 된다 — clientId로 거른다). 지난달 말일 밤 근무가 있으면 1일 몫을 센다 */
  schedules: readonly Schedule[];
  /** 연초~전월 사용량 — 활동지원 이월·돌봄코치 연간용 */
  historicalSchedules: Schedule[];
  /** 지난 달 사용량이 없다(받는 중·실패·받지 않는 역할) — 이월은 0, 돌봄코치 연간 줄은 내지 않는다 */
  historicalUnavailable: boolean;
  year: number;
  month: number;
  /** 오늘("yyyy-MM-dd", 브라우저 날짜). 보는 달이 이번 달이 아니면 빈 목록 */
  today: string;
  holidaySet: Set<string>;
  /** 그 해 장기요양 단가 — 아직 받지 못했으면 null(요양급여 줄을 내지 않는다 — 0원으로 세면 잔액이 부푼다) */
  unitPrices: UnitPrice[] | null;
  /** 이번 달이 설날·추석 달인지 — 서울시 명절 추가 */
  isHolidaySeasonMonth: boolean;
}

const LTC_KEYS = LTC_VISIT_SERVICES as readonly string[];

function row(key: string, label: string, unit: RemainingUnit, assigned: number, used: number): RemainingAsOfYesterdayRow {
  const usedThroughYesterday = unit === "원" ? Math.round(used) : round2(used);
  const assignedValue = unit === "원" ? Math.round(assigned) : round2(assigned);
  return { key, label, unit, assigned: assignedValue, usedThroughYesterday, remaining: round2(assignedValue - usedThroughYesterday) };
}

/** 대상자 한 명의 바우처별 오늘 기준 잔액 — 서비스 표 순서, 요양급여 합산은 끝. */
export function buildRemainingAsOfYesterday(input: RemainingAsOfYesterdayInput): RemainingAsOfYesterdayRow[] {
  const { client, year, month, today, holidaySet, historicalSchedules, historicalUnavailable } = input;
  const monthPrefix = buildMonthPrefix(year, month);
  if (!today.startsWith(monthPrefix)) return [];
  const monthStart = `${monthPrefix}01`;
  const mine = input.schedules.filter((s) => s.clientId === client.id);
  const limits = client.serviceLimits ?? {};
  const rows: RemainingAsOfYesterdayRow[] = [];

  for (const service of SERVICE_NAMES) {
    if (limits[service] === undefined || LTC_KEYS.includes(service)) continue;
    const ofService = mine.filter((s) => s.service === service);

    if (countsSessions(service)) {
      // 회차 — 공휴일 자동 회차 문서도 실적으로 센다(현황 표 `getSeniorSessionCount`와 같다).
      const assigned = Math.max(0, getSeniorSessionLimit(client) - getSeniorHolidayAutoCount(client.id, year, month, mine, holidaySet));
      const used = ofService.filter((s) => s.date >= monthStart && s.date < today).length;
      rows.push(row(service, service, "회", assigned, used));
      continue;
    }

    const used = ofService.reduce(
      (sum, s) => sum + getHoursBetweenDates(s, monthStart, today) + getBonusHoursBetweenDates(s, monthStart, today, holidaySet),
      0,
    );
    const assigned = isActivityVoucherService(service)
      ? computeActivityLimitParts(client, {
        year, month, historicalSchedules, holidaySet, isHolidaySeasonMonth: input.isHolidaySeasonMonth, historicalUnavailable,
      }).effectiveLimitHours
      : limits[service];
    if (assigned === undefined) continue;
    rows.push(row(service, service, "h", assigned, used));

    if (hasAnnualLimit(service) && client.careCoachAnnualLimit !== undefined && !historicalUnavailable) {
      // 연간 = 지난 달까지(이력, 연 경계 자정 넘김은 그 해 몫만) + 이달 1일 ~ 어제. 연간 한도는 실근무만 센다(현황 ⑦과 같다).
      const before = calcCareCoachUsedHoursForYear(client.id, String(year), historicalSchedules);
      const thisMonth = ofService.reduce((sum, s) => sum + getHoursBetweenDates(s, monthStart, today), 0);
      rows.push(row(`${service}${ANNUAL_KEY_SUFFIX}`, `${service}(연간)`, "h", client.careCoachAnnualLimit, before + thisMonth));
    }
  }

  const ltcLimit = input.unitPrices !== null ? ltcMonthlyLimitOf(client, input.unitPrices) : undefined;
  if (ltcLimit !== undefined && input.unitPrices !== null) {
    const unitPrices = input.unitPrices;
    // 방문 금액은 시작일 달에 귀속한다(현황 '요양급여 합산'과 같다) — 어제 밤 시작한 방문은 어제 몫이다.
    const used = mine
      .filter((s) => LTC_KEYS.includes(s.service) && s.date >= monthStart && s.date < today)
      .reduce((sum, s) => sum + ltcAmountOf(s.service, client.longTermCareGrade, s.hours ?? 0, s.date, unitPrices, holidaySet), 0);
    rows.push(row(LTC_AMOUNT_KEY, LTC_AMOUNT_KEY, "원", ltcLimit, used));
  }

  return rows;
}

/** 잔액 칸 글자 — 시간은 소수 2자리까지(현황 표와 같다), 회는 정수, 원은 천 단위 쉼표. */
export function formatRemainingAmount(value: number, unit: RemainingUnit): string {
  if (unit === "원") return `${Math.round(value).toLocaleString("ko-KR")}원`;
  return `${round2(value)}${unit}`;
}
