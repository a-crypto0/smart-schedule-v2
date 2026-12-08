// src/domain/service/serviceRegistry.test.ts
// 레지스트리가 **옮기기 전 상수 집합과 같은 답**을 내는지 고정한다.
//
// 기대값은 레지스트리에서 파생하지 않고 전부 손으로 적는다. 레지스트리를 기준으로
// 기대값을 만들면 표가 틀려도 테스트는 통과한다 — 그러면 아무것도 지키지 못한다.
// 아래 목록은 이 PR 직전 코드의 상수 집합을 그대로 옮겨 적은 것이다.
import { describe, expect, it } from "vitest";
import {
  ANNUAL_LIMIT_SERVICE,
  SELF_PAY_SERVICE,
  SERVICE_NAMES,
  SERVICE_RULES,
  countsSessions,
  hasAnnualLimit,
  hasExtendedOption,
  isActivityVoucherService,
  isSelfPayService,
  isServiceName,
  overlapsVisitServices,
  serviceDisplay,
  serviceUnitLabel,
  typeABonusPriority,
  allowsConcurrentClients,
  allowsPairSupport,
  getDailyLimitHours,
  hasBreakDeduction,
  hasLtcAmountSurcharge,
  hasNoBonus,
  isDailyLimitHard,
  isLtcVisitService,
  isPayrollService,
  isTypeABonusService,
  serviceRule,
  statutorySundayFactor,
  usesHalfHourRounding,
  voucherKindOfService,
} from "@/domain/service/serviceRegistry";

/** 앱이 제공하는 서비스 — 표 선언 순서 = 화면·선택 상자 순서(손으로 적는다). */
const SERVICES = ["활동지원", "방문요양", "주간활동", "데이케어", "방문목욕", "시니어", "돌봄코치", "일용근로", "자부담"] as const;

/** 옮기기 전 상수 집합 (파일:줄은 이 PR 직전 기준) */
const BEFORE = {
  // workCalculation.ts:13
  BREAK_SERVICES: ["돌봄코치", "일용근로"],
  // workCalculation.ts:14
  NO_BONUS_SERVICES: ["시니어", "주간활동", "데이케어"],
  // workCalculation.ts:18
  TYPE_A_SERVICES: ["활동지원", "자부담"],
  // workCalculation.ts:29
  HALF_HOUR_ROUNDING_SERVICES: ["활동지원", "자부담"],
  // workCalculation.ts:25 · overlap.ts:62 · clientLimitFields.ts:9 · constants/services.ts:28
  LTC_SERVICES: ["방문요양", "데이케어", "방문목욕"],
  // overlap.ts:59
  FACILITY_SERVICES: ["주간활동", "데이케어"],
  // payroll.ts:18
  PAYROLL_SCHEDULE_SERVICES: ["돌봄코치", "일용근로"],
} as const;

const matching = (predicate: (service: string) => boolean) =>
  [...SERVICES].filter(predicate).sort();

const sorted = (names: readonly string[]) => [...names].sort();

describe("serviceRegistry — 옮기기 전 상수 집합과 같은 답", () => {
  it("covers exactly the services the app offers", () => {
    // 표에 빠진 서비스가 있으면 그 서비스는 모든 능력이 false가 된다(조용한 값 변화).
    expect(SERVICE_NAMES).toEqual([...SERVICES]);
  });

  it("matches BREAK_SERVICES", () => {
    expect(matching(hasBreakDeduction)).toEqual(sorted(BEFORE.BREAK_SERVICES));
  });

  it("matches NO_BONUS_SERVICES", () => {
    expect(matching(hasNoBonus)).toEqual(sorted(BEFORE.NO_BONUS_SERVICES));
  });

  it("matches TYPE_A_SERVICES", () => {
    expect(matching(isTypeABonusService)).toEqual(sorted(BEFORE.TYPE_A_SERVICES));
  });

  it("matches HALF_HOUR_ROUNDING_SERVICES", () => {
    expect(matching(usesHalfHourRounding)).toEqual(sorted(BEFORE.HALF_HOUR_ROUNDING_SERVICES));
  });

  it("matches the 장기요양 방문 3종 set that was written out four times", () => {
    expect(matching(isLtcVisitService)).toEqual(sorted(BEFORE.LTC_SERVICES));
  });

  it("matches FACILITY_SERVICES", () => {
    expect(matching(allowsConcurrentClients)).toEqual(sorted(BEFORE.FACILITY_SERVICES));
  });

  it("matches PAYROLL_SCHEDULE_SERVICES", () => {
    expect(matching(isPayrollService)).toEqual(sorted(BEFORE.PAYROLL_SCHEDULE_SERVICES));
  });

  it("matches getDailyLimitHours 그대로", () => {
    // 활동지원 12 · 장기요양 방문 3종 8 · 시니어 3 · 나머지 제한 없음
    const limits = Object.fromEntries(SERVICES.map((s) => [s, getDailyLimitHours(s)]));
    expect(limits).toEqual({
      활동지원: 12,
      방문요양: 8,
      데이케어: 8,
      방문목욕: 8,
      시니어: 3,
      주간활동: undefined,
      돌봄코치: undefined,
      일용근로: undefined,
      자부담: undefined,
    });
  });

  it("keeps 시니어 as the only hard daily limit", () => {
    expect(matching(isDailyLimitHard)).toEqual(["시니어"]);
  });

  it("matches voucherKindOfService 그대로", () => {
    const kinds = Object.fromEntries(SERVICES.map((s) => [s, voucherKindOfService(s)]));
    expect(kinds).toEqual({
      활동지원: "activity",
      방문요양: "ltc",
      데이케어: "ltc",
      방문목욕: "ltc",
      돌봄코치: "careCoach",
      주간활동: null,
      시니어: null,
      일용근로: null,
      자부담: null,
    });
  });

  it("opens 2인 동시 지원 only to the 시간제 방문 서비스 — 장기요양·기관·시니어는 닫는다", () => {
    // 2026-10-27 사용자 결정: 활동지원·자부담·돌봄코치·일용근로(서로 섞어 짝 가능).
    // 장기요양은 금액이 회당이라 2건이면 금액이 두 배가 되고, 기관 서비스는 이미 여럿을 함께 돌본다.
    expect(matching(allowsPairSupport)).toEqual(sorted(["활동지원", "자부담", "돌봄코치", "일용근로"]));
  });

  it("keeps 방문요양 as the only 요양급여 금액 가산 서비스", () => {
    // ltcVisitSurchargeFactor의 `if (service !== "방문요양") return 1`과 같은 답이어야 한다.
    expect(matching(hasLtcAmountSurcharge)).toEqual(["방문요양"]);
  });
});

describe("serviceRegistry — 일요일 배수", () => {
  it("gives 장기요양 방문 0.3 and the rest 0.5", () => {
    // 종전: `effectiveSegMin * (LTC_SERVICES.has(service) ? 0.3 : 0.5)` — 이 분기는
    // 가산 없음·바우처형을 걸러낸 뒤에만 닿으므로 나머지 서비스만 비교하면 된다.
    expect(statutorySundayFactor("방문요양")).toBe(0.3);
    expect(statutorySundayFactor("방문목욕")).toBe(0.3);
    expect(statutorySundayFactor("돌봄코치")).toBe(0.5);
    expect(statutorySundayFactor("일용근로")).toBe(0.5);
  });

  it("gives 데이케어 no factor at all — the rule was dead, not 0.3", () => {
    // 데이케어는 "가산 없음"이 먼저라 0.3배에 한 번도 닿지 않았다. 표에서는 애초에
    // 값을 가질 수 없다(bonus: "none"에 sundayFactor를 붙이면 컴파일 오류).
    expect(statutorySundayFactor("데이케어")).toBeUndefined();
    expect(hasNoBonus("데이케어")).toBe(true);
  });

  it("gives 바우처형·가산없음 no statutory factor", () => {
    for (const service of ["활동지원", "자부담", "시니어", "주간활동"]) {
      expect(statutorySundayFactor(service)).toBeUndefined();
    }
  });
});

describe("serviceRegistry — 표에 없는 서비스", () => {
  // 옛 문서·수기 입력에 표 밖의 서비스명이 남아 있을 수 있다. 종전 `Set.has()`가
  // 전부 false를 돌려주던 자리이므로 답이 달라지면 저장값이 조용히 바뀐다.
  const unknown = "없는서비스";

  it("is not a known service", () => {
    expect(serviceRule(unknown)).toBeUndefined();
  });

  it("answers false to every capability, exactly like the old Sets", () => {
    expect(hasBreakDeduction(unknown)).toBe(false);
    expect(isTypeABonusService(unknown)).toBe(false);
    expect(usesHalfHourRounding(unknown)).toBe(false);
    expect(allowsConcurrentClients(unknown)).toBe(false);
    expect(allowsPairSupport(unknown)).toBe(false);
    expect(isLtcVisitService(unknown)).toBe(false);
    expect(hasLtcAmountSurcharge(unknown)).toBe(false);
    expect(isPayrollService(unknown)).toBe(false);
    expect(isDailyLimitHard(unknown)).toBe(false);
    expect(getDailyLimitHours(unknown)).toBeUndefined();
    expect(voucherKindOfService(unknown)).toBeNull();
  });

  it("⚠️ keeps 가산 없음 = false so an unknown service still gets its bonus", () => {
    // 종전 NO_BONUS_SERVICES.has("없는서비스")도 false였다. true로 바꾸면 그 근무의
    // 가산이 조용히 0이 된다 — 정리 작업이 값을 바꾸면 안 된다.
    expect(hasNoBonus(unknown)).toBe(false);
    expect(statutorySundayFactor(unknown)).toBeUndefined(); // 호출부가 ?? 0.5로 받는다
  });
});

describe("serviceRegistry — 표 자체의 정합성", () => {
  it("gives every 장기요양 방문 서비스 an ltc voucher and an 8h daily limit", () => {
    for (const name of SERVICE_NAMES) {
      const rule = SERVICE_RULES[name];
      if (!rule.ltcVisit) continue;
      expect(rule.voucher).toBe("ltc");
      expect(rule.dailyLimit).toEqual({ hours: 8, hard: false });
    }
  });

  it("gives 금액 가산 only to 장기요양 방문 서비스", () => {
    for (const name of SERVICE_NAMES) {
      const rule = SERVICE_RULES[name];
      if (rule.ltcAmountSurcharge) expect(rule.ltcVisit).toBe(true);
    }
  });

  it("pairs 30분 격자 with the 바우처형 가산 — 두 규칙은 한 몸이다", () => {
    // 자부담이 활동지원과 격자가 달라 저장값이 어긋났던 적이 있다(2026-08 수정).
    for (const name of SERVICE_NAMES) {
      const rule = SERVICE_RULES[name];
      expect(rule.halfHourRounding).toBe(rule.bonus === "typeA");
    }
  });
});

describe("serviceRegistry — 이름 비교를 대신하는 능력(설계 D5-02)", () => {
  it("counts only 시니어 in 회차", () => {
    expect(matching(countsSessions)).toEqual(["시니어"]);
    expect(serviceUnitLabel("시니어")).toBe("회");
    expect(serviceUnitLabel("활동지원")).toBe("h");
  });

  it("gives the 연간 한도 to 돌봄코치 only", () => {
    expect(matching(hasAnnualLimit)).toEqual(["돌봄코치"]);
    expect(ANNUAL_LIMIT_SERVICE).toBe("돌봄코치");
  });

  it("lets only 시니어 overlap 방문형 서비스 of the same client", () => {
    expect(matching(overlapsVisitServices)).toEqual(["시니어"]);
  });

  it("offers 확장형 on 주간활동 only", () => {
    expect(matching(hasExtendedOption)).toEqual(["주간활동"]);
  });

  it("uses the 활동지원 바우처 for 활동지원 only", () => {
    expect(matching(isActivityVoucherService)).toEqual(["활동지원"]);
  });

  it("marks 자부담 as the only 본인 부담 service", () => {
    expect(matching(isSelfPayService)).toEqual(["자부담"]);
    expect(SELF_PAY_SERVICE).toBe("자부담");
  });

  it("gives 활동지원 the 4h 캡 before 자부담", () => {
    expect(typeABonusPriority("활동지원")).toBe(0);
    expect(typeABonusPriority("자부담")).toBe(1);
    expect(typeABonusPriority("돌봄코치")).toBe(0);
    expect(typeABonusPriority("없는서비스")).toBe(0);
  });

  it("knows its own names and nothing else", () => {
    for (const service of SERVICES) expect(isServiceName(service)).toBe(true);
    for (const value of ["없는서비스", "주간활동(확장형)", "constructor", "toString", undefined, 1]) {
      expect(isServiceName(value)).toBe(false);
    }
  });

  it("answers false and 시간 for an unknown service", () => {
    const unknown = "없는서비스";
    expect(countsSessions(unknown)).toBe(false);
    expect(hasAnnualLimit(unknown)).toBe(false);
    expect(overlapsVisitServices(unknown)).toBe(false);
    expect(hasExtendedOption(unknown)).toBe(false);
    expect(isSelfPayService(unknown)).toBe(false);
  });
});

describe("serviceRegistry — 표시(약어·색·배지·카드·설명)", () => {
  it("keeps the 약어 one 글자 per service, as written before the move", () => {
    const abbr = Object.fromEntries(SERVICES.map((s) => [s, serviceDisplay(s).abbr]));
    expect(abbr).toEqual({
      활동지원: "활", 방문요양: "요", 주간활동: "주", 데이케어: "데", 방문목욕: "목",
      시니어: "시", 돌봄코치: "코", 일용근로: "일", 자부담: "자",
    });
  });

  it("keeps the 색 hex as written before the move", () => {
    const colors = Object.fromEntries(SERVICES.map((s) => [s, serviceDisplay(s).color]));
    expect(colors).toEqual({
      활동지원: "#60A5FA", 방문요양: "#22C55E", 주간활동: "#8968D6", 데이케어: "#8968D6", 방문목욕: "#2AA3B8",
      시니어: "#9CA3AF", 돌봄코치: "#FACC15", 일용근로: "#6B7280", 자부담: "#DC4B4B",
    });
  });

  it("gives every service literal Tailwind 배지·카드 classes and a 설명", () => {
    for (const service of SERVICES) {
      const display = serviceDisplay(service);
      expect(display.badge, service).toMatch(/^bg-[a-z]+-\d+ text-[a-z]+(-\d+)?$/);
      expect(display.card, service).toMatch(/^bg-[a-z]+-50 border-[a-z]+-\d+$/);
      expect(display.description.length, service).toBeGreaterThan(5);
    }
  });

  it("says 확장형 takes the year's fixed hours from 복지부, like the glossary (A2-002)", () => {
    const text = serviceDisplay("주간활동").description;
    expect(text).toContain("복지부");
    expect(text).toContain("그 해 정해진 시간");
    expect(text).not.toMatch(/확장형 시간만큼|활동지원 한도에서 차감/);
  });

  it("draws an unknown service in gray with its own name as the 약어", () => {
    expect(serviceDisplay("옛서비스")).toEqual({
      abbr: "옛서비스", color: "#6B7280", badge: "bg-gray-600 text-white", card: "bg-gray-50 border-gray-200", description: "",
    });
  });
});
