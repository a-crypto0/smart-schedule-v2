import { describe, expect, it } from "vitest";
import { parseClientForm, type ClientFormState } from "./clientForm";

function state(over: Partial<ClientFormState> = {}): ClientFormState {
  return {
    voucher: { 복지부: "", 서울시: "", 지역구: "" },
    carryoverStartMonth: "1",
    initialCarryover: "",
    holidayExtraHours: "",
    splitBonusAtMidnight: false,
    dayActivityLimit: "",
    dayActivityExtended: false,
    dayActivityExtendedHours: "",
    ltcGrade: "",
    ltcAmount: "",
    ltcLimits: { 방문요양: "", 데이케어: "", 방문목욕: "" },
    limits: { 시니어: "", 돌봄코치: "", 일용근로: "", 자부담: "" },
    careCoachAnnual: "",
    assignedIds: [],
    isAdminUser: false,
    ...over,
  };
}

describe("parseClientForm", () => {
  it("produces empty errors and delete-all for a blank form", () => {
    const r = parseClientForm(state());
    expect(r.errors).toEqual({});
    expect(r.updates.serviceLimits).toEqual({});
    expect(r.deleteFields).toContain("활동지원Voucher");
    expect(r.deleteFields).toContain("장기요양Grade");
    expect(r.deleteFields).toContain("돌봄코치AnnualLimit");
  });

  it("sums voucher components into the 활동지원 service limit", () => {
    const r = parseClientForm(state({ voucher: { 복지부: "20", 서울시: "10", 지역구: "5" } }));
    expect(r.errors).toEqual({});
    expect(r.updates.serviceLimits!["활동지원"]).toBe(35);
    expect(r.updates["활동지원Voucher"]).toEqual({ 복지부: 20, 서울시: 10, 지역구: 5 });
    expect(r.deleteFields).not.toContain("활동지원Voucher");
  });

  it("flags negative/invalid voucher values with field-scoped keys", () => {
    const r = parseClientForm(state({ voucher: { 복지부: "-3", 서울시: "abc", 지역구: "" } }));
    expect(r.errors["voucher-복지부"]).toBeTruthy();
    expect(r.errors["voucher-서울시"]).toBeTruthy();
  });

  it("requires extended hours when 확장형 is checked", () => {
    const r = parseClientForm(state({ dayActivityExtended: true, dayActivityExtendedHours: "" }));
    expect(r.errors["dayActivityExtended"]).toBeTruthy();
  });

  it("keeps 확장형 hours and includes them in updates when valid", () => {
    const r = parseClientForm(state({ dayActivityExtended: true, dayActivityExtendedHours: "8" }));
    expect(r.errors).toEqual({});
    expect(r.updates["주간활동ExtendedHours"]).toBe(8);
  });

  it("rejects non-integer 시니어 session limits", () => {
    const r = parseClientForm(state({ limits: { 시니어: "20.5", 돌봄코치: "", 일용근로: "", 자부담: "" } }));
    expect(r.errors["limit-시니어"]).toBe("정수만 입력 가능합니다.");
  });

  it("parses LTC grade/amount and comma amounts", () => {
    const r = parseClientForm(state({ ltcGrade: "1등급", ltcAmount: "1,500,000" }));
    expect(r.errors).toEqual({});
    expect(r.updates["장기요양Grade"]).toBe("1등급");
    expect(r.updates["장기요양MonthlyAmount"]).toBe(1500000);
  });

  it("includes assignedStaffIds only for admins", () => {
    const asStaff = parseClientForm(state({ assignedIds: ["u1"], isAdminUser: false }));
    expect(asStaff.updates.assignedStaffIds).toBeUndefined();
    const asAdmin = parseClientForm(state({ assignedIds: ["u1", "u2"], isAdminUser: true }));
    expect(asAdmin.updates.assignedStaffIds).toEqual(["u1", "u2"]);
  });

  it("sets splitBonusAtMidnight only when true, else deletes it", () => {
    expect(parseClientForm(state({ splitBonusAtMidnight: true })).updates["splitBonusAtMidnight"]).toBe(true);
    expect(parseClientForm(state({ splitBonusAtMidnight: false })).deleteFields).toContain("splitBonusAtMidnight");
  });

  it("always writes the carryover start month as an integer", () => {
    const r = parseClientForm(state({ carryoverStartMonth: "10" }));
    expect(r.updates["활동지원CarryoverStartMonth"]).toBe(10);
  });
});
