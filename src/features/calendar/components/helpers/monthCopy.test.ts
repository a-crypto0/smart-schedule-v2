import { describe, expect, it } from "vitest";
import { buildMonthCopyPlan, copyWorkInput, mapDateByWeekAndDow } from "@/features/calendar/components/helpers/monthCopy";
import type { Schedule } from "@/types";

const schedule = (over: Partial<Schedule>): Schedule => ({
  id: "s1",
  date: "2026-06-01",
  clientId: "c1",
  clientName: "김영희",
  service: "활동지원",
  workerId: "w1",
  workerName: "박철수",
  startTime: "09:00",
  endTime: "12:00",
  hours: 3,
  note: "",
  createdBy: "u",
  updatedBy: "u",
  createdAt: "",
  updatedAt: "",
  ...over,
});

describe("mapDateByWeekAndDow", () => {
  it("maps the Nth weekday of the source month to the Nth weekday of the target month", () => {
    // 2026-06-01은 첫 번째 월요일 → 2026년 7월 첫 번째 월요일은 07-06
    expect(mapDateByWeekAndDow("2026-06-01", 2026, 7)).toBe("2026-07-06");
    // 2026-06-09는 두 번째 화요일 → 7월 두 번째 화요일은 07-14
    expect(mapDateByWeekAndDow("2026-06-09", 2026, 7)).toBe("2026-07-14");
  });

  it("returns null when the target month has no Nth weekday", () => {
    // 2026-03-30은 다섯 번째 월요일. 2026년 4월에는 월요일이 4번뿐(06,13,20,27).
    expect(mapDateByWeekAndDow("2026-03-30", 2026, 4)).toBeNull();
  });

  it("handles year boundary (December → January)", () => {
    // 2025-12-03은 첫 번째 수요일 → 2026년 1월 첫 번째 수요일은 01-07
    expect(mapDateByWeekAndDow("2025-12-03", 2026, 1)).toBe("2026-01-07");
  });
});

describe("buildMonthCopyPlan", () => {
  it("copies schedules to week-aligned dates", () => {
    const plan = buildMonthCopyPlan({
      sourceSchedules: [schedule({ date: "2026-06-01" })],
      targetYear: 2026,
      targetMonth: 7,
      existingSchedules: [],
      holidaySet: new Set(),
      skipHolidays: false,
    });
    expect(plan.items).toHaveLength(1);
    expect(plan.items[0].targetDate).toBe("2026-07-06");
    expect(plan.conflicts).toHaveLength(0);
    expect(plan.dropped).toHaveLength(0);
  });

  it("drops schedules whose week slot disappears in the target month", () => {
    const plan = buildMonthCopyPlan({
      sourceSchedules: [schedule({ date: "2026-03-30" })], // 5번째 월요일
      targetYear: 2026,
      targetMonth: 4,
      existingSchedules: [],
      holidaySet: new Set(),
      skipHolidays: false,
    });
    expect(plan.items).toHaveLength(0);
    expect(plan.dropped).toHaveLength(1);
  });

  it("drops schedules landing on holidays when skipHolidays is on", () => {
    const plan = buildMonthCopyPlan({
      sourceSchedules: [schedule({ date: "2026-06-01" })],
      targetYear: 2026,
      targetMonth: 7,
      existingSchedules: [],
      holidaySet: new Set(["2026-07-06"]),
      skipHolidays: true,
    });
    expect(plan.items).toHaveLength(0);
    expect(plan.dropped).toHaveLength(1);
  });

  it("skips conflicts against existing target-month schedules", () => {
    const plan = buildMonthCopyPlan({
      sourceSchedules: [schedule({ date: "2026-06-01" })],
      targetYear: 2026,
      targetMonth: 7,
      existingSchedules: [
        schedule({ id: "e1", date: "2026-07-06", startTime: "10:00", endTime: "11:00" }),
      ],
      holidaySet: new Set(),
      skipHolidays: false,
    });
    expect(plan.items).toHaveLength(0);
    expect(plan.conflicts).toHaveLength(1);
    expect(plan.conflicts[0].targetDate).toBe("2026-07-06");
  });

  it("detects conflicts between two copied schedules themselves", () => {
    const plan = buildMonthCopyPlan({
      sourceSchedules: [
        schedule({ id: "a", date: "2026-06-01" }),
        // 다른 날짜였지만 대상 월에서 같은 날로 매핑되는 경우는 없음 —
        // 대신 같은 날 같은 인력의 두 근무가 시간까지 겹치면 뒤 근무가 충돌 처리되는지 확인
        schedule({ id: "b", date: "2026-06-01", startTime: "10:00", endTime: "13:00", clientId: "c2", clientName: "박철수" }),
      ],
      targetYear: 2026,
      targetMonth: 7,
      existingSchedules: [],
      holidaySet: new Set(),
      skipHolidays: false,
    });
    expect(plan.items).toHaveLength(1);
    expect(plan.conflicts).toHaveLength(1);
  });

  it("excludes senior public-holiday auto sessions from copying", () => {
    const plan = buildMonthCopyPlan({
      sourceSchedules: [schedule({ isPublicHolidaySession: true, service: "시니어" })],
      targetYear: 2026,
      targetMonth: 7,
      existingSchedules: [],
      holidaySet: new Set(),
      skipHolidays: false,
    });
    expect(plan.items).toHaveLength(0);
    expect(plan.dropped).toHaveLength(0);
    expect(plan.conflicts).toHaveLength(0);
  });
});

describe("buildMonthCopyPlan — 2인 동시 지원", () => {
  it("does not carry the one-off 2인 동시 지원: the pair's second shift becomes a conflict", () => {
    const plan = buildMonthCopyPlan({
      sourceSchedules: [
        schedule({ id: "kim", workerId: "w1", pairSupport: true }),
        schedule({ id: "lee", workerId: "w2", workerName: "이영수", pairSupport: true }),
      ],
      targetYear: 2026,
      targetMonth: 7,
      existingSchedules: [],
      holidaySet: new Set(),
      skipHolidays: false,
    });
    expect(plan.items).toHaveLength(1);
    expect(plan.conflicts).toHaveLength(1);
  });
});

describe("copyWorkInput — 지정 휴게(휴게시간 추가)", () => {
  it("날짜만 바꾸고 지정 휴게를 그대로 싣는다", () => {
    const source = schedule({
      service: "돌봄코치", startTime: "21:00", endTime: "06:00", isOvernightEnd: true,
      breakStart: "01:00", breakEnd: "03:00",
    });
    expect(copyWorkInput(source, "2026-07-06")).toEqual({
      date: "2026-07-06", startTime: "21:00", endTime: "06:00", service: "돌봄코치", isOvernightEnd: true,
      breakStart: "01:00", breakEnd: "03:00",
    });
  });

  it("휴게 공제 서비스가 아니면 휴게를 싣지 않는다", () => {
    const source = schedule({ breakStart: "10:00", breakEnd: "11:00" });
    expect(copyWorkInput(source, "2026-07-06")).not.toHaveProperty("breakStart");
  });

  it("계획의 복사본도 원본 휴게를 들고 간다(2인 동시 지원 표시만 뺀다)", () => {
    const source = schedule({
      id: "src", service: "돌봄코치", startTime: "09:00", endTime: "17:00",
      breakStart: "12:00", breakEnd: "14:00", pairSupport: true,
    });
    const plan = buildMonthCopyPlan({
      sourceSchedules: [source], targetYear: 2026, targetMonth: 7,
      existingSchedules: [], holidaySet: new Set(), skipHolidays: false,
    });
    expect(plan.items).toHaveLength(1);
    expect(plan.items[0].source).toMatchObject({ breakStart: "12:00", breakEnd: "14:00" });
  });
});
