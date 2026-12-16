// src/domain/client/clientEditorForm.test.ts
// 대상자 한도 저장 규칙. 여기서 정하는 값이 바우처 계산 전체의 입력이라 회귀가 비싸다.
import { describe, expect, it } from "vitest";
import { buildClientEditorUpdate, clientEditorFieldsFromClient, type ClientEditorFormValues } from "@/domain/client/clientEditorForm";
import { applyClientMutationForAudit, normalizeClientMutationInput } from "@/domain/client/clientMutation";
import { buildClientMonthSummaries } from "@/domain/client/clientMonthSummary";
import { groupSchedulesByClient } from "@/domain/schedule/summaryAggregation";
import type { Client, Schedule } from "@/types";

const form = (over: Partial<ClientEditorFormValues> = {}): ClientEditorFormValues => ({
  voucher: { national: "", metro: "", district: "" },
  carryoverStartMonth: "1",
  carryoverStartYear: "",
  initialCarryover: "",
  holidayExtraHours: "",
  splitBonusAtMidnight: false,
  dayActivityLimit: "",
  dayActivityExtended: false,
  dayActivityExtendedHours: "",
  ltcGrade: "",
  ltcDaycareBonus: false,
  ltcLimits: {},
  limits: {},
  careCoachAnnual: "",
  availableWindows: undefined,
  defaultSessionHours: "",
  team: "",
  assigneeIds: [],
  isAdmin: true,
  ...over,
});

describe("buildClientEditorUpdate", () => {
  it("sums the 활동지원 monthly limit from the three funding sources", () => {
    // 활동지원 한도는 직접 입력이 아니라 재원 합계로 정해진다.
    const { updates } = buildClientEditorUpdate(form({
      voucher: { national: "40", metro: "10", district: "5" },
    }));

    expect(updates.serviceLimits?.["활동지원"]).toBe(55);
    expect(updates["activitySupportVoucher"]).toEqual({ national: 40, metro: 10, district: 5 });
  });

  it("deletes a field when its input is cleared (빈 칸 = 삭제)", () => {
    // 남겨두면 예전 한도가 계속 적용된다 — 빈 칸은 0이 아니라 삭제여야 한다.
    const { updates, deleteFields } = buildClientEditorUpdate(form());

    expect(deleteFields).toEqual(expect.arrayContaining([
      "activitySupportVoucher", "activitySupportInitialCarryover", "activitySupportLunarHolidayExtraHours",
      "splitBonusAtMidnight", "dayActivityExtendedHours",
      "longTermCareGrade", "longTermCareDaycareBonus", "careCoachAnnualLimit",
    ]));
    expect(updates["longTermCareDaycareBonus"]).toBeUndefined();
  });

  it("treats a 0-hour 명절 추가 as 없음", () => {
    const { updates, deleteFields } = buildClientEditorUpdate(form({ holidayExtraHours: "0" }));
    expect(updates["activitySupportLunarHolidayExtraHours"]).toBeUndefined();
    expect(deleteFields).toContain("activitySupportLunarHolidayExtraHours");
  });

  // 월 한도액은 대상자에 없다 — 단가표의 등급별 한도액에서 계산하고 대상자는 데이케어 가산 여부만 갖는다(사용자 결정 2026-12-16).
  it("데이케어 가산은 가산 있는 등급(1~5등급)에서만 true로 저장하고, 해제·등급 없음·인지지원등급은 키를 지운다", () => {
    const checked = buildClientEditorUpdate(form({ ltcGrade: "3등급", ltcDaycareBonus: true }));
    expect(checked.updates.longTermCareDaycareBonus).toBe(true);
    expect(checked.deleteFields).not.toContain("longTermCareDaycareBonus");

    for (const input of [
      { ltcGrade: "3등급", ltcDaycareBonus: false },
      { ltcGrade: "", ltcDaycareBonus: true },
      { ltcGrade: "인지지원등급", ltcDaycareBonus: true },
    ]) {
      const result = buildClientEditorUpdate(form(input));
      expect(result.updates.longTermCareDaycareBonus).toBeUndefined();
      expect(result.deleteFields).toContain("longTermCareDaycareBonus");
    }
    expect(Object.keys(checked.updates)).not.toContain("longTermCareMonthlyAmount");
  });

  it("requires hours when 확장형 is checked", () => {
    const { errors } = buildClientEditorUpdate(form({ dayActivityExtended: true, dayActivityExtendedHours: "" }));
    expect(errors["dayActivityExtended"]).toBeDefined();
  });

  it("requires a year for a new initial carryover but preserves unchanged legacy values", () => {
    const input = form({ initialCarryover: "20", carryoverStartYear: "" });
    expect(buildClientEditorUpdate(input).errors.carryoverStartYear).toBeDefined();
    const legacy = { id: "legacy", name: "대상자", assigneeIds: [], isActive: true,
      createdAt: "2026-01-01", activitySupportInitialCarryover: 20 };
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
      voucher: { national: "-1", metro: "", district: "" },
      dayActivityLimit: "abc",
    }));

    expect(result.errors["voucher-national"]).toBeDefined();
    expect(result.errors["dayActivity"]).toBeDefined();
    // 오류가 있으면 부분 저장이 일어나지 않아야 한다.
    expect(result.updates).toEqual({});
    expect(result.deleteFields).toEqual([]);
  });

  it("only lets an admin change assignment and team", () => {
    const asAdmin = buildClientEditorUpdate(form({ isAdmin: true, assigneeIds: ["w1"], team: "1팀" }));
    expect(asAdmin.updates.assigneeIds).toEqual(["w1"]);
    expect(asAdmin.updates.team).toBe("1팀");

    const asStaff = buildClientEditorUpdate(form({ isAdmin: false, assigneeIds: ["w1"], team: "1팀" }));
    expect(asStaff.updates.assigneeIds).toBeUndefined();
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

// 편집 화면 → 서버 검증 → 저장 문서 → 현황 표. 예전에는 편집이 serviceLimits.시니어에 쓰고
// 현황은 아무도 쓰지 않는 시니어SessionLimit만 읽어, 고친 값이 반영되지 않고 늘 20회였다(A2-004).
describe("시니어 회차 한도 — 편집 → 저장 문서 → 현황 (A2-004)", () => {
  const base: Client = {
    id: "client-1", name: "대상자 1", assigneeIds: [], isActive: true, createdAt: "2026-01-01T00:00:00.000Z",
  };

  /** 라우트와 같은 순서: 폼 → normalizeClientMutationInput(서버 검증) → update(맵은 통째로 교체). */
  function saveFromEditor(existing: Client, values: Partial<ClientEditorFormValues>): Client {
    const { errors, updates, deleteFields } = buildClientEditorUpdate(form(values), existing);
    expect(errors).toEqual({});
    const item = normalizeClientMutationInput({ id: existing.id, data: updates, deleteFields });
    return applyClientMutationForAudit(existing, existing.id, item.data, item.deleteFields);
  }

  /** 2026-08 — 평일 공휴일(8/17 월) 1일은 근무가 없어도 회차를 소진한 것으로 차감된다. */
  function seniorRow(saved: Client) {
    const schedules: Schedule[] = ["2026-08-10", "2026-08-11"].map((date, index) => ({
      id: `sn-${index}`, date, clientId: saved.id, clientName: saved.name, service: "시니어",
      workerId: "worker-1", workerName: "인력 1", startTime: "09:00", endTime: "11:00", hours: 2, note: "",
      createdBy: "admin-1", updatedBy: "admin-1", createdAt: `${date}T00:00:00.000Z`, updatedAt: `${date}T00:00:00.000Z`,
    }));
    const [summary] = buildClientMonthSummaries({
      clients: [saved],
      schedulesByClient: groupSchedulesByClient(schedules),
      monthStartSchedules: schedules,
      historicalSchedules: [],
      year: 2026,
      month: 8,
      monthPrefix: "2026-08-",
      holidaySet: new Set(["2026-08-17"]),
      unitPrices: [],
      isHolidaySeasonMonth: false,
    });
    return summary.services.find((row) => row.service === "시니어");
  }

  it("편집에서 입력한 회차가 현황 배정에 반영된다", () => {
    const saved = saveFromEditor(base, { limits: { 시니어: "15" } });

    expect(saved.serviceLimits?.["시니어"]).toBe(15);
    expect(seniorRow(saved)?.limitHours).toBe(14); // 15 − 평일 공휴일 1 (예전에는 20 − 1 = 19)
    expect(seniorRow(saved)?.usedHours).toBe(2);
  });

  it("빈 칸이면 기본 20회로 계산한다", () => {
    const saved = saveFromEditor({ ...base, serviceLimits: { 시니어: 15 } }, { limits: { 시니어: "" } });

    expect(saved.serviceLimits?.["시니어"]).toBeUndefined(); // 맵을 통째로 바꾸므로 키가 사라진다
    expect(seniorRow(saved)?.limitHours).toBe(19); // 20 − 1
  });
});

describe("clientEditorFieldsFromClient — 문서 → 폼 초기값", () => {
  const full = {
    id: "c1", name: "홍길동", isActive: true, createdAt: "", assigneeIds: ["w1", "w2"], team: "1팀",
    activitySupportVoucher: { national: 120, district: 4.5 }, activitySupportCarryoverStartMonth: 3, activitySupportCarryoverStartYear: 2026,
    activitySupportInitialCarryover: 5, activitySupportLunarHolidayExtraHours: 8, splitBonusAtMidnight: true,
    serviceLimits: { 활동지원: 124.5, 주간활동: 100, 방문요양: 30, 시니어: 12 }, dayActivityExtendedHours: 20,
    longTermCareGrade: "3등급", longTermCareDaycareBonus: true, careCoachAnnualLimit: 240,
    availableWindows: { 1: [{ startTime: "09:00", endTime: "18:00" }] }, defaultSessionHours: 3,
  } as Client;

  it("숫자는 문자열로, 없는 값은 빈 칸으로 — 시작월만 비면 1", () => {
    const fields = clientEditorFieldsFromClient(full);
    expect(fields.voucher).toEqual({ national: "120", metro: "", district: "4.5" });
    expect(fields.dayActivityLimit).toBe("100");
    expect(fields.ltcLimits.방문요양).toBe("30");
    expect(fields.limits.시니어).toBe("12");
    expect(fields.dayActivityExtended).toBe(true);
    expect(fields.ltcDaycareBonus).toBe(true);
    expect(fields.assigneeIds).toEqual(["w1", "w2"]);
    expect(fields.assigneeIds).not.toBe(full.assigneeIds);
    expect(clientEditorFieldsFromClient({ id: "c2", name: "빈", isActive: true, createdAt: "" } as Client)).toMatchObject({
      carryoverStartMonth: "1", carryoverStartYear: "", dayActivityExtended: false, ltcDaycareBonus: false, team: "", assigneeIds: [], availableWindows: undefined,
    });
  });

  it("초기값을 그대로 저장하면 지울 키가 없고 값이 문서와 같다", () => {
    const { errors, updates, deleteFields } = buildClientEditorUpdate({ ...clientEditorFieldsFromClient(full), isAdmin: true }, full);
    expect(errors).toEqual({});
    expect(deleteFields).toEqual([]);
    expect(updates).toMatchObject({
      activitySupportVoucher: { national: 120, district: 4.5 }, serviceLimits: { 활동지원: 124.5, 주간활동: 100, 방문요양: 30, 시니어: 12 },
      dayActivityExtendedHours: 20, longTermCareDaycareBonus: true, careCoachAnnualLimit: 240, team: "1팀", assigneeIds: ["w1", "w2"],
    });
  });
});
