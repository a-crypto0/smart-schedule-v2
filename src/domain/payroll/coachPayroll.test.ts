// src/domain/payroll/coachPayroll.test.ts
import { describe, expect, it } from "vitest";
import { calcCoachShiftHours, resolveCoachPayroll, summarizeCoachPayroll, type CoachMonthlyInput } from "@/domain/payroll/coachPayroll";
import { buildCoachMonthlyInputs, summarizePayroll } from "@/domain/payroll/payroll";
import type { HouseCoachShift } from "@/types";

// 운영 엑셀(2026-07 주거코치 근무표)의 코드표·급여 실측치를 픽스처로 사용한다.
// 시급 12,121원 기준: N10 = 기본 121,210 + 연장 12,122 + 야간 30,305 = 163,637 등.
const WAGE = 12121;

function shift(overrides: Partial<HouseCoachShift>): HouseCoachShift {
  return {
    id: "shift-1",
    coachId: "coach-1",
    coachName: "A",
    date: "2026-07-02",
    startTime: "20:00",
    endTime: "09:00",
    isOvernightEnd: true,
    breakMinutes: 180,
    nightBreakMinutes: 180,
    note: "",
    createdBy: "admin-1",
    updatedBy: "admin-1",
    createdAt: "2026-07-01T00:00:00.000Z",
    updatedAt: "2026-07-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("calcCoachShiftHours", () => {
  it("N10(20:00~익9:00, 휴게 3h 야간대): 근로 10h, 연장 2h, 야간 5h", () => {
    const hours = calcCoachShiftHours(shift({}), new Set());
    expect(hours).toEqual({
      rawMinutes: 780,
      breakMinutes: 180,
      workMinutes: 600,
      overtimeMinutes: 120,
      nightMinutes: 300,
      holidayMinutes: 0,
    });
  });

  it("M10(같은 시간대, 휴게 주간대): 야간 8h", () => {
    const hours = calcCoachShiftHours(shift({ nightBreakMinutes: 0 }), new Set());
    expect(hours.nightMinutes).toBe(480);
    expect(hours.workMinutes).toBe(600);
  });

  it("D8(09:00~18:00, 휴게 1h): 연장·야간 없음", () => {
    const hours = calcCoachShiftHours(
      shift({ startTime: "09:00", endTime: "18:00", isOvernightEnd: false, breakMinutes: 60, nightBreakMinutes: 0 }),
      new Set(),
    );
    expect(hours).toEqual({
      rawMinutes: 540,
      breakMinutes: 60,
      workMinutes: 480,
      overtimeMinutes: 0,
      nightMinutes: 0,
      holidayMinutes: 0,
    });
  });

  it("N11.5(19:00~익9:30, 휴게 3h 야간대): 연장 3.5h, 야간 5h", () => {
    const hours = calcCoachShiftHours(
      shift({ startTime: "19:00", endTime: "09:30", breakMinutes: 180, nightBreakMinutes: 180 }),
      new Set(),
    );
    expect(hours.workMinutes).toBe(690);
    expect(hours.overtimeMinutes).toBe(210);
    expect(hours.nightMinutes).toBe(300);
  });

  it("공휴일은 시작일 귀속: 시작일이 공휴일이면 근로 전체가 휴일근로", () => {
    const holidays = new Set(["2026-07-17"]);
    const onHoliday = calcCoachShiftHours(shift({ date: "2026-07-17" }), holidays);
    expect(onHoliday.holidayMinutes).toBe(600);
    // 전날 시작해 공휴일 아침에 끝나는 근무는 휴일근로 0 (엑셀 공N 코드와 동일)
    const dayBefore = calcCoachShiftHours(shift({ date: "2026-07-16" }), holidays);
    expect(dayBefore.holidayMinutes).toBe(0);
  });

  it("격일제는 일요일 무가산: 일요일 시작 근무도 휴일근로 0", () => {
    // 2026-07-05는 일요일
    const hours = calcCoachShiftHours(shift({ date: "2026-07-05" }), new Set());
    expect(hours.holidayMinutes).toBe(0);
  });

  it("레거시 문서 호환: breakMinutes 없음 → 60분, nightBreakMinutes 없음 → 야간 공제 0", () => {
    const hours = calcCoachShiftHours(
      shift({ breakMinutes: undefined, nightBreakMinutes: undefined }),
      new Set(),
    );
    expect(hours.breakMinutes).toBe(60);
    expect(hours.workMinutes).toBe(720);
    expect(hours.nightMinutes).toBe(480);
  });

  // 휴게 0분이 기본값 60분으로 바뀌던 사고(A6-001) — 저장된 0은 0, 키가 없을 때만 60이다.
  it("휴게 경계: 0분이면 공제 없음, 30분이면 30분, 키가 없으면 60분", () => {
    const base = { startTime: "09:00", endTime: "13:00", isOvernightEnd: false, nightBreakMinutes: 0 };
    const zero = calcCoachShiftHours(shift({ ...base, breakMinutes: 0 }), new Set());
    expect(zero).toMatchObject({ rawMinutes: 240, breakMinutes: 0, workMinutes: 240 });
    const thirty = calcCoachShiftHours(shift({ ...base, breakMinutes: 30 }), new Set());
    expect(thirty).toMatchObject({ breakMinutes: 30, workMinutes: 210 });
    const legacy = calcCoachShiftHours(shift({ ...base, breakMinutes: undefined }), new Set());
    expect(legacy).toMatchObject({ breakMinutes: 60, workMinutes: 180 });
  });

  it("휴게 0분 야간 근무는 야간대 겹침 전부가 야간근로다", () => {
    const hours = calcCoachShiftHours(shift({ breakMinutes: 0, nightBreakMinutes: 0 }), new Set());
    expect(hours).toMatchObject({ breakMinutes: 0, workMinutes: 780, overtimeMinutes: 300, nightMinutes: 480 });
  });

  it("마커(주휴/연차/교육)는 근로시간이 없다", () => {
    for (const dayType of ["weeklyRest", "annualLeave", "education"] as const) {
      const hours = calcCoachShiftHours(shift({ dayType }), new Set(["2026-07-02"]));
      expect(hours.workMinutes).toBe(0);
      expect(hours.holidayMinutes).toBe(0);
    }
  });
});

// 근무 1건 단위 분(minute) 픽스처 — calcCoachShiftHours 결과와 동일 형태
const N10 = { workMinutes: 600, overtimeMinutes: 120, nightMinutes: 300, holidayMinutes: 0 };
const 공N10 = { ...N10, holidayMinutes: 600 };
const M10 = { workMinutes: 600, overtimeMinutes: 120, nightMinutes: 480, holidayMinutes: 0 };
const N115 = { workMinutes: 690, overtimeMinutes: 210, nightMinutes: 300, holidayMinutes: 0 };
const 공N115 = { ...N115, holidayMinutes: 690 };

function coachInput(overrides: Partial<CoachMonthlyInput>): CoachMonthlyInput {
  return {
    coachId: "coach-1",
    coachName: "A",
    workShifts: [],
    annualLeaveDays: 0,
    weeklyRestDays: 0,
    educationMinutes: 0,
    ...overrides,
  };
}

const JULY_HOLIDAYS = ["2026-07-17"]; // 제헌절

describe("summarizeCoachPayroll — 엑셀 2026-07 실측치", () => {
  const rateSheet = { defaultRate: WAGE, rates: {} };

  it("코치 A: N10×14 + 연차 1, 소정 7h → 총 2,834,062원", () => {
    const summary = summarizeCoachPayroll({
      coaches: [coachInput({ workShifts: Array(14).fill(N10), annualLeaveDays: 1 })],
      monthHolidayDates: JULY_HOLIDAYS,
      config: { coachParams: { "coach-1": { dailyContractHours: 7, weeklyRestEligible: true } } },
      rateSheet,
    });
    const row = summary.rows[0];
    expect(row.basePay).toBe(1696940);
    expect(row.overtimePay).toBe(169708);
    expect(row.nightPay).toBe(424270);
    expect(row.holidayWorkPay).toBe(0);
    expect(row.weeklyRestPay).toBe(373450);      // (140 + (1+1)×7) × 2,425
    expect(row.paidHolidayPay).toBe(84847);      // 1 × 7h × 12,121
    expect(row.annualLeavePay).toBe(84847);
    expect(row.extraPay).toBe(0);
    expect(row.totalPay).toBe(2834062);
  });

  it("코치 B: N10×14 + 공N10×1 + 연차 1, 소정 7h → 총 3,082,559원", () => {
    const summary = summarizeCoachPayroll({
      coaches: [coachInput({ workShifts: [...Array(14).fill(N10), 공N10], annualLeaveDays: 1 })],
      monthHolidayDates: JULY_HOLIDAYS,
      config: { coachParams: { "coach-1": { dailyContractHours: 7, weeklyRestEligible: true } } },
      rateSheet,
    });
    const row = summary.rows[0];
    expect(row.basePay).toBe(1818150);
    expect(row.overtimePay).toBe(181830);
    expect(row.nightPay).toBe(454575);
    expect(row.holidayWorkPay).toBe(60610);
    expect(row.weeklyRestPay).toBe(397700);
    expect(row.totalPay).toBe(3082559);
  });

  it("대체 인력 E: M10×2, 주휴 비대상 → 주휴·유급휴일 0, 총 363,640원", () => {
    const summary = summarizeCoachPayroll({
      coaches: [coachInput({ workShifts: [M10, M10] })],
      monthHolidayDates: JULY_HOLIDAYS,
      config: { coachParams: { "coach-1": { dailyContractHours: 8, weeklyRestEligible: false } } },
      rateSheet,
    });
    const row = summary.rows[0];
    expect(row.basePay).toBe(242420);
    expect(row.overtimePay).toBe(24244);
    expect(row.nightPay).toBe(96976);
    expect(row.weeklyRestPay).toBe(0);
    expect(row.paidHolidayPay).toBe(0);
    expect(row.totalPay).toBe(363640);
  });

  it("코치 F(2시설): N11.5×15 + 공N11.5×1, 소정 8h — 주휴 174h 캡 + 근무 단위 반올림 → 총 3,643,196원", () => {
    const summary = summarizeCoachPayroll({
      coaches: [coachInput({ workShifts: [...Array(15).fill(N115), 공N115] })],
      monthHolidayDates: JULY_HOLIDAYS,
      config: { coachParams: { "coach-1": { dailyContractHours: 8, weeklyRestEligible: true } } },
      rateSheet,
    });
    const row = summary.rows[0];
    expect(row.basePay).toBe(2230272);          // 16 × round(11.5h × 12,121) — 월 합계 일괄이면 2,230,264
    expect(row.overtimePay).toBe(339424);       // 16 × round(3.5h × 6,061)
    expect(row.nightPay).toBe(484880);
    expect(row.holidayWorkPay).toBe(69702);
    expect(row.weeklyRestCountedHours).toBe(174); // 184 + 8 > 174 → 캡
    expect(row.weeklyRestPay).toBe(421950);
    expect(row.paidHolidayPay).toBe(96968);
    expect(row.annualLeavePay).toBe(0);
    expect(row.totalPay).toBe(3643196);
  });

  it("연차수당은 원 단위 올림(ROUNDUP): 소정 7.5h → 90,908원", () => {
    const summary = summarizeCoachPayroll({
      coaches: [coachInput({ annualLeaveDays: 1 })],
      monthHolidayDates: [],
      config: { coachParams: { "coach-1": { dailyContractHours: 7.5, weeklyRestEligible: true } } },
      rateSheet,
    });
    expect(summary.rows[0].annualLeavePay).toBe(90908); // ceil(7.5 × 12,121 = 90,907.5)
  });

  it("교육·회의 추가급여 = 시간 × 시급", () => {
    const summary = summarizeCoachPayroll({
      coaches: [coachInput({ educationMinutes: 120 })],
      monthHolidayDates: [],
      config: null,
      rateSheet,
    });
    expect(summary.rows[0].extraPay).toBe(24242);
  });

  it("파라미터 미설정 코치는 기본값(소정 8h, 주휴 대상)으로 계산한다", () => {
    const summary = summarizeCoachPayroll({
      coaches: [coachInput({ workShifts: [N10] })],
      monthHolidayDates: JULY_HOLIDAYS,
      config: null,
      rateSheet,
    });
    const row = summary.rows[0];
    expect(row.dailyContractHours).toBe(8);
    expect(row.paidHolidayPay).toBe(96968);
  });
});

describe("buildCoachMonthlyInputs", () => {
  it("PayrollSummary에서 코치별 근무/마커 집계를 뽑아낸다", () => {
    const base = {
      coachId: "coach-1",
      coachName: "A",
      startTime: "20:00",
      endTime: "09:00",
      isOvernightEnd: true,
      breakMinutes: 180,
      nightBreakMinutes: 180,
      note: "",
      createdBy: "admin-1",
      updatedBy: "admin-1",
      createdAt: "2026-07-01T00:00:00.000Z",
      updatedAt: "2026-07-01T00:00:00.000Z",
    };
    const summary = summarizePayroll({
      schedules: [],
      houseCoachShifts: [
        { ...base, id: "s1", date: "2026-07-02" },
        { ...base, id: "s2", date: "2026-07-17" },
        { ...base, id: "s3", date: "2026-07-03", dayType: "weeklyRest", startTime: "00:00", endTime: "00:00", isOvernightEnd: false },
        { ...base, id: "s4", date: "2026-07-06", dayType: "annualLeave", startTime: "00:00", endTime: "00:00", isOvernightEnd: false },
        { ...base, id: "s5", date: "2026-07-08", dayType: "education", startTime: "00:00", endTime: "00:00", isOvernightEnd: false, educationMinutes: 90 },
      ],
      holidaySet: new Set(["2026-07-17"]),
      monthRange: { from: "2026-07-01", to: "2026-07-31" },
    });

    expect(summary.monthHolidayDates).toEqual(["2026-07-17"]);
    const inputs = buildCoachMonthlyInputs(summary);
    expect(inputs).toHaveLength(1);
    expect(inputs[0].workShifts).toHaveLength(2);
    expect(inputs[0].workShifts[1].holidayMinutes).toBe(600); // 7/17 시작 근무만 휴일근로
    expect(inputs[0].annualLeaveDays).toBe(1);
    expect(inputs[0].weeklyRestDays).toBe(1);
    expect(inputs[0].educationMinutes).toBe(90);
  });
});

describe("resolveCoachPayroll — 급여 파라미터의 정본은 관리자 전용 문서(설계 D3-06)", () => {
  const moved = { "coach-1": { dailyContractHours: 7, weeklyRestEligible: true } };
  const old = { "coach-2": { dailyContractHours: 8, weeklyRestEligible: false } };

  it("관리자 전용 문서가 있으면 그것을 쓰고, 프리셋 문서에 옛 사본이 남았는지만 따로 알린다", () => {
    expect(resolveCoachPayroll({ coachParams: moved }, { coachParams: old })).toEqual({ coachParams: moved, legacy: true });
    expect(resolveCoachPayroll({ coachParams: moved }, {})).toEqual({ coachParams: moved, legacy: false });
  });

  it("아직 옮기지 않았으면 옛 사본을 쓰고, 둘 다 없으면 빈 맵(기본 8시간·주휴 대상)", () => {
    expect(resolveCoachPayroll(null, { coachParams: old })).toEqual({ coachParams: old, legacy: true });
    expect(resolveCoachPayroll(null, null)).toEqual({ coachParams: {}, legacy: false });
  });
});
