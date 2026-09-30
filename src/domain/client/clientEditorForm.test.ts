// src/domain/client/clientEditorForm.test.ts
// 대상자 한도 저장 규칙. 여기서 정하는 값이 바우처 계산 전체의 입력이라 회귀가 비싸다.
import { describe, expect, it } from "vitest";
import { buildClientEditorUpdate, type ClientEditorFormValues } from "@/domain/client/clientEditorForm";

const form = (over: Partial<ClientEditorFormValues> = {}): ClientEditorFormValues => ({
  voucher: { 복지부: "", 서울시: "", 지역구: "" },
  carryoverStartMonth: "1",
  carryoverStartYear: "",
  initialCarryover: "",
  holidayExtraHours: "",
  splitBonusAtMidnight: false,
  dayActivityLimit: "",
  dayActivityExtended: false,
  dayActivityExtendedHours: "",
  ltcGrade: "",
  ltcAmount: "",
  ltcLimits: {},
  limits: {},
  careCoachAnnual: "",
  availableWindows: undefined,
  defaultSessionHours: "",
  team: "",
  assignedStaffIds: [],
  isAdmin: true,
  ...over,
});

describe("buildClientEditorUpdate", () => {
  it("sums the 활동지원 monthly limit from the three funding sources", () => {
    // 활동지원 한도는 직접 입력이 아니라 재원 합계로 정해진다.
    const { updates } = buildClientEditorUpdate(form({
      voucher: { 복지부: "40", 서울시: "10", 지역구: "5" },
    }));

    expect(updates.serviceLimits?.["활동지원"]).toBe(55);
    expect(updates["활동지원Voucher"]).toEqual({ 복지부: 40, 서울시: 10, 지역구: 5 });
  });

  it("deletes a field when its input is cleared (빈 칸 = 삭제)", () => {
    // 남겨두면 예전 한도가 계속 적용된다 — 빈 칸은 0이 아니라 삭제여야 한다.
    const { updates, deleteFields } = buildClientEditorUpdate(form());

    expect(deleteFields).toEqual(expect.arrayContaining([
      "활동지원Voucher", "활동지원InitialCarryover", "활동지원명절추가시간",
      "splitBonusAtMidnight", "주간활동ExtendedHours",
      "장기요양Grade", "장기요양MonthlyAmount", "돌봄코치AnnualLimit",
    ]));
    expect(updates["장기요양MonthlyAmount"]).toBeUndefined();
  });

  it("treats a 0-hour 명절 추가 as 없음", () => {
    const { updates, deleteFields } = buildClientEditorUpdate(form({ holidayExtraHours: "0" }));
    expect(updates["활동지원명절추가시간"]).toBeUndefined();
    expect(deleteFields).toContain("활동지원명절추가시간");
  });

  it("strips thousands separators from the 장기요양 amount", () => {
    const { updates } = buildClientEditorUpdate(form({ ltcAmount: "1,530,000" }));
    expect(updates["장기요양MonthlyAmount"]).toBe(1_530_000);
  });

  it("requires hours when 확장형 is checked", () => {
    const { errors } = buildClientEditorUpdate(form({ dayActivityExtended: true, dayActivityExtendedHours: "" }));
    expect(errors["dayActivityExtended"]).toBeDefined();
  });

  it("requires a year for a new initial carryover but preserves unchanged legacy values", () => {
    const input = form({ initialCarryover: "20", carryoverStartYear: "" });
    expect(buildClientEditorUpdate(input).errors.carryoverStartYear).toBeDefined();
    const legacy = { id: "legacy", name: "대상자", assignedStaffIds: [], isActive: true,
      createdAt: "2026-01-01", 활동지원InitialCarryover: 20 };
    expect(buildClientEditorUpdate(input, legacy).errors.carryoverStartYear).toBeUndefined();
    expect(buildClientEditorUpdate(form({ initialCarryover: "25" }), legacy).errors.carryoverStartYear).toBeDefined();
  });

  it("rejects a fractional 시니어 session limit (회차는 정수)", () => {
    const fractional = buildClientEditorUpdate(form({ limits: { 시니어: "20.5" } }));
    expect(fractional.errors["limit-시니어"]).toBe("정수만 입력 가능합니다.");

    const whole = buildClientEditorUpdate(form({ limits: { 시니어: "20" } }));
    expect(whole.errors).toEqual({});
    expect(whole.updates.serviceLimits?.["시니어"]).toBe(20);
  });

  it("rejects negative and non-numeric input, and writes nothing when invalid", () => {
    const result = buildClientEditorUpdate(form({
      voucher: { 복지부: "-1", 서울시: "", 지역구: "" },
      ltcAmount: "abc",
    }));

    expect(result.errors["voucher-복지부"]).toBeDefined();
    expect(result.errors["ltcAmount"]).toBeDefined();
    // 오류가 있으면 부분 저장이 일어나지 않아야 한다.
    expect(result.updates).toEqual({});
    expect(result.deleteFields).toEqual([]);
  });

  it("only lets an admin change assignment and team", () => {
    const asAdmin = buildClientEditorUpdate(form({ isAdmin: true, assignedStaffIds: ["w1"], team: "1팀" }));
    expect(asAdmin.updates.assignedStaffIds).toEqual(["w1"]);
    expect(asAdmin.updates.team).toBe("1팀");

    const asStaff = buildClientEditorUpdate(form({ isAdmin: false, assignedStaffIds: ["w1"], team: "1팀" }));
    expect(asStaff.updates.assignedStaffIds).toBeUndefined();
    expect(asStaff.updates.team).toBeUndefined();
    expect(asStaff.deleteFields).not.toContain("team"); // 건드리지 않는다(삭제도 아님)
  });

  it("keeps splitBonusAtMidnight as a true-or-absent flag", () => {
    expect(buildClientEditorUpdate(form({ splitBonusAtMidnight: true })).updates.splitBonusAtMidnight).toBe(true);
    expect(buildClientEditorUpdate(form({ splitBonusAtMidnight: false })).deleteFields).toContain("splitBonusAtMidnight");
  });
});

describe("이용 가능 시간대 · 1회 이용시간", () => {
  const windows = { 1: [{ startTime: "09:00", endTime: "12:00" }] };

  it("값이 있으면 updates로, 없으면 키를 지운다", () => {
    const set = buildClientEditorUpdate(form({ availableWindows: windows, defaultSessionHours: "2.5" }));
    expect(set.updates.availableWindows).toEqual(windows);
    expect(set.updates.defaultSessionHours).toBe(2.5);

    const unset = buildClientEditorUpdate(form());
    expect(unset.deleteFields).toContain("availableWindows");
    expect(unset.deleteFields).toContain("defaultSessionHours");
  });

  // 빈 객체를 그대로 저장하면 "제약 없음"이 아니라 "전 요일 불가"가 된다.
  it("요일이 하나도 없는 빈 객체는 미설정으로 되돌린다", () => {
    const result = buildClientEditorUpdate(form({ availableWindows: {} }));
    expect(result.updates.availableWindows).toBeUndefined();
    expect(result.deleteFields).toContain("availableWindows");
  });

  it("잘못된 시간대는 저장 전에 막는다", () => {
    const result = buildClientEditorUpdate(form({
      availableWindows: { 1: [{ startTime: "18:00", endTime: "09:00" }] },
    }));
    expect(result.errors.availableWindows).toBeDefined();
    expect(result.updates).toEqual({});
  });

  it("1회 이용시간 범위를 검사한다", () => {
    expect(buildClientEditorUpdate(form({ defaultSessionHours: "0" })).errors.defaultSessionHours).toBeDefined();
    expect(buildClientEditorUpdate(form({ defaultSessionHours: "25" })).errors.defaultSessionHours).toBeDefined();
  });
});
