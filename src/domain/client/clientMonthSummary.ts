// src/domain/client/clientMonthSummary.ts
// 대상자별 월 현황(바우처 표)의 업무 규칙 — 운영자가 실제로 읽는 배정·사용·잔여를 만든다.
//
// 예전에는 ManagerSummaryPanel.tsx의 143줄짜리 useMemo 안에만 있었다. 도메인 함수 7개를
// 조합해 쓰지만 **조합 규칙 자체가 업무 규칙**인데도 .tsx 안이라 테스트가 없었다.
//
// 여기서 결정하는 것(순서가 곧 규칙이다):
//   ① 확장형 차감 → ② 시니어 회차·평일 공휴일 자동 차감 → ③ 복지부 이월 →
//   ④ 서울시 명절 추가 → ⑤ 유효 한도 → ⑥ 다음달 이월 예상 → ⑦ 돌봄코치 연간
// ①의 확장형 차감은 복지부에서 빼므로 ③·⑥의 월 배정도 `복지부 − 확장형`이다(A2-002) — 한도만 줄이고
// 이월을 빼기 전 복지부로 계산하면 "잔여가 그대로 이월된다"가 깨져 이월이 매달 차감 시간만큼 부푼다.
import type { Client, Schedule } from "@/types";
import { countsSessions, hasAnnualLimit, isActivityVoucherService, LTC_VISIT_SERVICES } from "@/domain/service/serviceRegistry";
import { getSeniorHolidayAutoCount, getSeniorSessionCount } from "@/domain/schedule/seniorSessions";
import { computeActivityLimitParts } from "@/domain/client/activityLimit";
import { calcCareCoachAnnualStats } from "@/domain/schedule/careCoachLimit";
import { getSeniorSessionLimit, getWelfareAllocationAfterExtended } from "@/domain/client/clientLimits";
import { getBonusHoursForMonthPrefix, getHoursForMonthPrefix } from "@/domain/schedule/monthlyAttribution";
import { getSchedulesForClient } from "@/domain/schedule/summaryAggregation";
import { ltcAmountOf } from "@/domain/service/voucherPricing";
import type { UnitPrice } from "@/types";

export interface ServiceRow {
  service: string;
  usedHours: number;
  bonusHours: number;
  limitHours: number | undefined;
  carryoverHours: number;
  복지부Base: number;                      // 복지부 월 배정 입력값(확장형 차감 전)
  extendedDeduction: number;               // 주간활동 확장형 — 그 해의 차감 시간 중 복지부에서 실제로 뺀 시간
  holidayBonusHours: number;               // 서울시 명절 추가 — 명절 달 활동지원 한도에 더한 시간
  effectiveLimitHours: number | undefined;
  annualStats?: { usedSoFar: number; remainingAnnual: number; annualLimit: number };
  totalCost: number;
  // 인력별 하위 행은 이름이 아니라 workerId로 묶는다 — 이름으로 묶으면 동명이인이 한 줄로 합쳐지고,
  // 개명한 인력은 근무에 남은 옛 이름 사본 때문에 두 줄이 된다(E15).
  workerBreakdown: Record<string, number>;      // workerId → hours (effectiveHours + bonusHours)
  workerBonusBreakdown: Record<string, number>; // workerId → 가산(추가 수당) 시간만
  workerNames: Record<string, string>;          // workerId → 표시 이름(그 달 가장 늦은 근무의 이름 — 개명 뒤 이름)
  nextCarryover: number;                   // 활동지원 복지부 다음달 이월 예상
  visitCount: number;                      // LTC 방문 횟수
}

interface ClientSummary {
  client: Client;
  totalUsed: number;
  totalBonus: number;
  totalCount: number;
  totalCost: number;
  services: ServiceRow[];
}

export interface ClientMonthSummaryInput {
  clients: Client[];
  /** 이번 달 귀속 근무를 대상자별로 묶은 것(±1일 포함 구독에서 걸러낸 결과) */
  schedulesByClient: Map<string, Schedule[]>;
  /** 시작일이 이번 달인 근무 — 돌봄코치 연간 통계가 historicalSchedules와 겹치지 않게 한다 */
  monthStartSchedules: Schedule[];
  /** 연초~전월 근무 — 이월·연간 통계용 */
  historicalSchedules: Schedule[];
  /**
   * 이 역할은 지난 달 사용량을 받지 않는다(주거코치 겸직 — 서버가 admin·staff에게만 준다, A3-003).
   * 그때 `historicalSchedules`는 늘 비어 있는데, 빈 이력으로 이월을 계산하면 지난 달 사용량이 0으로 잡혀
   * 월 배정이 그대로 쌓인다(3월이면 복지부 100h에 이월 200h). 실패가 아니라 이 역할의 정상 화면이라
   * 경고로 막을 수도 없으므로, 이월·다음달 이월 예상·돌봄코치 연간을 **계산하지 않는다** — 배정은
   * 이번 달 기본 배정(한도 + 명절 추가)만 남는다. 이월은 0 이상이라 이 값은 실제 배정보다 작거나 같아
   * 잔여를 부풀리지 않는다(이월 시작월의 설정 시드도 빼 단순하게 "이월 없음"으로 통일한다).
   */
  historicalUnavailable?: boolean;
  year: number;
  month: number;
  monthPrefix: string;
  holidaySet: Set<string>;
  unitPrices: UnitPrice[];
  /** 이번 달이 설날·추석 달인지 — 서울시 명절 추가 시간 적용 판정 */
  isHolidaySeasonMonth: boolean;
}

const LTC_KEYS = LTC_VISIT_SERVICES as readonly string[];

interface ServiceBucket {
  used: number;
  bonus: number;
  cost: number;
  workerBreakdown: Record<string, number>;
  workerBonusBreakdown: Record<string, number>;
  workerNames: Record<string, string>;
  /** workerId → 이름을 가져온 근무의 날짜·시각("YYYY-MM-DD HH:mm") — 가장 늦은 근무의 이름을 고른다. */
  workerNameAt: Record<string, string>;
  visitCount: number;
}

/**
 * 대상자 한 명의 근무를 서비스별로 모은다.
 *
 * 월말 익일 근무는 자정(00시) 기준으로 이번 달 귀속 실근무만 반영한다(월 한도 정합).
 * 가산도 실제 발생 비중으로 분할하고, **건수·방문비용만 시작일 달에 귀속**한다.
 * 시니어 공휴일 자동 카운트 행(isPublicHolidaySession)은 실적이 아니므로 제외한다.
 */
function bucketByService(
  clientSchedules: Schedule[],
  client: Client,
  input: ClientMonthSummaryInput,
): Map<string, ServiceBucket> {
  const { monthPrefix, holidaySet, unitPrices } = input;
  const serviceMap = new Map<string, ServiceBucket>();

  for (const s of clientSchedules) {
    const isHoliday = s.isPublicHolidaySession ?? false;
    if (countsSessions(s.service) && isHoliday) continue;

    const prev = serviceMap.get(s.service) ?? {
      used: 0, bonus: 0, cost: 0, workerBreakdown: {}, workerBonusBreakdown: {}, workerNames: {}, workerNameAt: {}, visitCount: 0,
    };
    const startsThisMonth = s.date.startsWith(monthPrefix);
    const hoursInMonth = getHoursForMonthPrefix(s, monthPrefix);
    const bonus = getBonusHoursForMonthPrefix(s, monthPrefix, holidaySet);
    const visitCost = startsThisMonth
      ? ltcAmountOf(s.service, client.longTermCareGrade, s.hours ?? 0, s.date, unitPrices, holidaySet)
      : 0;
    const isLTC = LTC_KEYS.includes(s.service);

    const wb = { ...prev.workerBreakdown };
    wb[s.workerId] = (wb[s.workerId] ?? 0) + hoursInMonth + bonus;
    const wbBonus = { ...prev.workerBonusBreakdown };
    if (bonus > 0) wbBonus[s.workerId] = (wbBonus[s.workerId] ?? 0) + bonus;
    const names = { ...prev.workerNames };
    const nameAt = { ...prev.workerNameAt };
    const at = `${s.date} ${s.startTime}`;
    if (!(s.workerId in nameAt) || at >= nameAt[s.workerId]) {
      names[s.workerId] = s.workerName;
      nameAt[s.workerId] = at;
    }

    serviceMap.set(s.service, {
      used: prev.used + hoursInMonth + bonus,
      bonus: prev.bonus + bonus,
      cost: prev.cost + visitCost,
      workerBreakdown: wb,
      workerBonusBreakdown: wbBonus,
      workerNames: names,
      workerNameAt: nameAt,
      visitCount: prev.visitCount + (isLTC && !isHoliday && startsThisMonth ? 1 : 0),
    });
  }

  return serviceMap;
}

/** 서비스 한 줄의 배정(한도)·이월·유효 한도·다음달 이월 예상을 결정한다. */
function buildServiceRow(
  service: string,
  bucket: ServiceBucket,
  client: Client,
  clientSchedules: Schedule[],
  input: ClientMonthSummaryInput,
): ServiceRow {
  const {
    year, month, holidaySet, historicalSchedules, historicalUnavailable = false, monthStartSchedules, isHolidaySeasonMonth,
  } = input;
  const { used, bonus, cost, workerBreakdown, workerBonusBreakdown, workerNames, visitCount } = bucket;

  // ①③④⑤ 활동지원은 바우처 상태(voucherUsage)와 같은 정본으로 배정을 만든다(`computeActivityLimitParts`):
  //   ① 그 해 확장형 차감(복지부 몫에서만) → ③ 복지부 이월(지난 달 사용량이 없는 역할은 0, 입력 주석) →
  //   ④ 서울시 명절 추가(명절 달에만, 이월 없음) → ⑤ 유효 한도 = ① + ③ + ④.
  const activity = isActivityVoucherService(service)
    ? computeActivityLimitParts(client, { year, month, historicalSchedules, holidaySet, isHolidaySeasonMonth, historicalUnavailable })
    : undefined;
  let limitHours = activity ? activity.limitHours : client.serviceLimits?.[service];
  const extendedDeduction = activity?.extendedDeduction ?? 0;

  // ② 시니어는 시간이 아니라 회차로 관리한다.
  //    평일 공휴일은 근무를 넣지 않아도 회차를 소진한 것으로 보고 배정(한도)에서 차감한다.
  let seniorSessionCount = 0;
  if (countsSessions(service)) {
    seniorSessionCount = getSeniorSessionCount(client.id, year, month, clientSchedules);
    const holidayAutoCount = getSeniorHolidayAutoCount(client.id, year, month, clientSchedules, holidaySet);
    limitHours = Math.max(0, getSeniorSessionLimit(client) - holidayAutoCount);
  }

  const carryoverHours = activity?.carryoverHours ?? 0;
  const 복지부Base = activity?.welfareBase ?? 0;
  const holidayBonusHours = activity?.holidayBonusHours ?? 0;
  const effectiveLimitHours = activity ? activity.effectiveLimitHours : limitHours;

  // ⑥ 다음달 이월 예상 — 잔여와 동일 기준(used = 실근무 + 가산 포함)으로 소진한다.
  // calcActiveSupportCarryover도 가산을 소진하므로, 이 예상값이 다음달 실제 이월과 일치한다.
  // 단 12월 잔여는 다음 해 1월로 이월되지 않으므로(연도 이월 금지) 예상치를 내지 않는다.
  // 이번 달 이월을 모르면(지난 달 사용량 없음) 다음 달 예상도 낼 수 없다.
  // 이번 달 배정도 ③과 같이 확장형을 뺀 복지부다 — 그래야 이 예상이 다음 달 ③과 같은 값이 된다.
  let nextCarryover = 0;
  if (isActivityVoucherService(service) && 복지부Base > 0 && month < 12 && !historicalUnavailable) {
    const nextBalance = (getWelfareAllocationAfterExtended(client, 복지부Base, year) + carryoverHours) - used;
    nextCarryover = nextBalance >= 0.5 ? nextBalance : 0;
  }

  // ⑦ 돌봄코치 연간 한도 — 지난 달 사용량이 없으면 이번 달만 더한 값이라 내지 않는다.
  let annualStats: ServiceRow["annualStats"] = undefined;
  if (hasAnnualLimit(service) && client.careCoachAnnualLimit !== undefined && !historicalUnavailable) {
    // historicalSchedules(연초~전월)와 중복되지 않도록 시작일이 이번 달인 근무만 전달
    const stats = calcCareCoachAnnualStats(
      client.id, client.careCoachAnnualLimit, historicalSchedules, monthStartSchedules, year,
    );
    annualStats = { ...stats, annualLimit: client.careCoachAnnualLimit };
  }

  return {
    service,
    usedHours: countsSessions(service) ? seniorSessionCount : used,
    bonusHours: bonus,
    limitHours,
    carryoverHours,
    복지부Base,
    extendedDeduction,
    holidayBonusHours,
    effectiveLimitHours,
    annualStats,
    totalCost: cost,
    workerBreakdown,
    workerBonusBreakdown,
    workerNames,
    nextCarryover,
    visitCount,
  };
}

/**
 * 대상자별 월 현황 — 근무가 하나도 없는 대상자는 제외하고, 사용시간 내림차순으로 정렬한다.
 * 반환값 하나가 현황 패널의 대상자 카드 하나다.
 */
export function buildClientMonthSummaries(input: ClientMonthSummaryInput): ClientSummary[] {
  const { clients, schedulesByClient, monthPrefix, holidaySet } = input;

  return clients
    .map((client): ClientSummary | null => {
      const cs = getSchedulesForClient(schedulesByClient, client.id);
      if (cs.length === 0) return null;

      const services = [...bucketByService(cs, client, input).entries()]
        .map(([service, bucket]) => buildServiceRow(service, bucket, client, cs, input))
        .sort((a, b) => b.usedHours - a.usedHours);

      // 건수는 시작일 달 기준, 실근무·가산은 자정 분할 후 이번 달 귀속분 기준
      const startCs = cs.filter((s) => s.date.startsWith(monthPrefix));
      const totalBonus = cs.reduce(
        (sum, s) => sum + getBonusHoursForMonthPrefix(s, monthPrefix, holidaySet),
        0,
      );
      const totalUsed = cs.reduce((sum, s) => sum + getHoursForMonthPrefix(s, monthPrefix), 0) + totalBonus;
      const totalCost = services.reduce((sum, r) => sum + r.totalCost, 0);

      return { client, totalUsed, totalBonus, totalCount: startCs.length, totalCost, services };
    })
    .filter((s): s is ClientSummary => s !== null)
    .sort((a, b) => b.totalUsed - a.totalUsed);
}
