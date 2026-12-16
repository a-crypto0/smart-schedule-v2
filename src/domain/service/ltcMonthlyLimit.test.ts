// src/domain/service/ltcMonthlyLimit.test.ts
// 장기요양 월 한도액 = 단가표의 등급별 한도액 × (1 + 데이케어 가산율). 가산은 1~2등급 10%, 3~5등급 20%, 인지지원등급 없음
// (사용자 결정 2026-12-16). 방문 단가 조회는 한도액 행을 단가로 잡지 않는다.
import { describe, expect, it } from "vitest";
import {
  LTC_MONTHLY_LIMIT_SERVICE,
  gradeHasDaycareBonus,
  ltcDaycareBonusRate,
  ltcMonthlyLimitInputs,
  ltcMonthlyLimitOf,
  ltcMonthlyLimitParts,
  planLtcMonthlyLimitSave,
} from "@/domain/service/ltcMonthlyLimit";
import { lookupUnitPrice } from "@/domain/service/voucherPricing";
import type { UnitPrice } from "@/types";

const row = (grade: string, basePrice: number, id = `limit-${grade}`): UnitPrice => ({
  id, year: 2026, service: LTC_MONTHLY_LIMIT_SERVICE, grade, minMinutes: 0, maxMinutes: 0, basePrice, createdAt: "", updatedAt: "",
});
const VISIT: UnitPrice = {
  id: "visit", year: 2026, service: "방문요양", grade: "공통", minMinutes: 0, maxMinutes: 600, basePrice: 30_000, createdAt: "", updatedAt: "",
};
const PRICES = [VISIT, row("1등급", 2_000_000), row("3등급", 1_500_000), row("5등급", 1_000_001), row("인지지원등급", 600_000)];

describe("ltcMonthlyLimitOf — 등급 한도액 + 데이케어 가산", () => {
  it.each([
    ["1등급", false, 2_000_000],
    ["1등급", true, 2_200_000],
    ["3등급", true, 1_800_000],
    ["5등급", true, 1_200_001], // 가산 200,000.2원 → 원 단위 반올림
    ["인지지원등급", true, 600_000], // 가산 없음
  ] as const)("%s · 가산 %s → %d원", (grade, bonus, expected) => {
    expect(ltcMonthlyLimitOf({ longTermCareGrade: grade, ...(bonus && { longTermCareDaycareBonus: true }) }, PRICES)).toBe(expected);
  });

  it("등급이 없거나 단가표에 그 등급 행이 없으면 한도 없음(undefined) — 0원으로 세지 않는다", () => {
    expect(ltcMonthlyLimitOf({}, PRICES)).toBeUndefined();
    expect(ltcMonthlyLimitOf({ longTermCareGrade: "2등급", longTermCareDaycareBonus: true }, PRICES)).toBeUndefined();
    expect(ltcMonthlyLimitOf({ longTermCareGrade: "3등급" }, [VISIT])).toBeUndefined();
  });

  it("가산 금액과 비율을 따로 준다(현황 '데이케어 가산 N% 포함')", () => {
    expect(ltcMonthlyLimitParts({ longTermCareGrade: "3등급", longTermCareDaycareBonus: true }, PRICES))
      .toEqual({ base: 1_500_000, bonusRate: 0.2, bonus: 300_000, total: 1_800_000 });
  });

  it("가산이 있는 등급은 1~5등급뿐이다", () => {
    expect(["1등급", "2등급", "3등급", "4등급", "5등급"].every(gradeHasDaycareBonus)).toBe(true);
    expect(gradeHasDaycareBonus("인지지원등급")).toBe(false);
    expect(gradeHasDaycareBonus(undefined)).toBe(false);
    expect(ltcDaycareBonusRate({ longTermCareGrade: "2등급" })).toBe(0);
    expect(ltcDaycareBonusRate({ longTermCareGrade: "2등급", longTermCareDaycareBonus: true })).toBe(0.1);
  });

  it("방문 단가 조회는 한도액 행을 단가로 잡지 않는다", () => {
    expect(lookupUnitPrice("방문요양", "3등급", 120, [row("3등급", 1_500_000)])).toBe(0);
    expect(lookupUnitPrice("방문요양", "3등급", 120, PRICES)).toBe(30_000);
  });
});

describe("planLtcMonthlyLimitSave — 단가표 화면의 한도액 칸 → 쓰기", () => {
  it("칸 초기값은 등급마다 한도액 글자, 없으면 빈 칸", () => {
    expect(ltcMonthlyLimitInputs(PRICES)).toEqual({
      "1등급": "2000000", "2등급": "", "3등급": "1500000", "4등급": "", "5등급": "1000001", "인지지원등급": "600000",
    });
  });

  it("새 값은 만들고, 바뀐 값은 그 행을 고치고, 같은 값은 건드리지 않고, 빈 칸은 지운다", () => {
    const plan = planLtcMonthlyLimitSave(2026, PRICES, {
      "1등급": "2,000,000", "2등급": "1,800,000", "3등급": "1600000", "4등급": "", "5등급": "", "인지지원등급": "600000",
    });
    expect(plan).toEqual({
      saves: [
        { year: 2026, service: LTC_MONTHLY_LIMIT_SERVICE, grade: "2등급", minMinutes: 0, maxMinutes: 0, basePrice: 1_800_000 },
        { id: "limit-3등급", year: 2026, service: LTC_MONTHLY_LIMIT_SERVICE, grade: "3등급", minMinutes: 0, maxMinutes: 0, basePrice: 1_600_000 },
      ],
      deletes: ["limit-5등급"],
    });
  });

  it("같은 등급 행이 둘이면 첫 행을 쓰고 나머지는 지운다(전년도 복사를 두 번 누른 경우)", () => {
    const prices = [row("1등급", 2_000_000, "a"), row("1등급", 1_900_000, "b")];
    expect(ltcMonthlyLimitOf({ longTermCareGrade: "1등급" }, prices)).toBe(2_000_000);
    expect(planLtcMonthlyLimitSave(2026, prices, ltcMonthlyLimitInputs(prices))).toEqual({ saves: [], deletes: ["b"] });
  });

  it.each(["abc", "0", "-5", "1.5"])("원 단위 양의 정수가 아니면(%s) 아무것도 쓰지 않고 그 등급을 알린다", (text) => {
    expect(planLtcMonthlyLimitSave(2026, PRICES, { ...ltcMonthlyLimitInputs(PRICES), "4등급": text }))
      .toEqual({ error: "4등급 월 한도액을 원 단위 숫자로 입력하세요." });
  });
});
