import { describe, expect, it } from "vitest";
import {
  assertCoachWeeklyHourLimit,
  buildCoachBackfillPlan,
  weekKey,
} from "@/domain/coach/coachAutoRoster";
import type { HouseCoachPayParams, HouseCoachShift } from "@/types";

// N10 프리셋: 20:00~익09:00, 휴게 180(야간대 180) → 실근로 10h
const shift = (over: Partial<HouseCoachShift>): HouseCoachShift => ({
  id: "s1",
  coachId: "A",
  coachName: "코치A",
  date: "2026-06-01",
  dayType: "work",
  shiftCode: "N10",
  startTime: "20:00",
  endTime: "09:00",
  isOvernightEnd: true,
  breakMinutes: 180,
  nightBreakMinutes: 180,
  note: "",
  createdBy: "u",
  updatedBy: "u",
  createdAt: "",
  updatedAt: "",
  ...over,
});

const params = (teamId: string): HouseCoachPayParams => ({
  dailyContractHours: 8,
  weeklyRestEligible: true,
  teamId,
});

const coaches = [
  { id: "A", name: "코치A" },
  { id: "B", name: "코치B" },
  { id: "D", name: "코치D" },
  { id: "C", name: "코치C" },
];

const coachParams = {
  A: params("T1"),
  B: params("T1"),
  D: params("T1"),
  C: params("T2"),
};

describe("weekKey", () => {
  it("월~일 주 기준으로 같은 주는 같은 월요일 키를 반환한다", () => {
    // 2026-06-01(월) ~ 06-07(일) 은 모두 06-01
    expect(weekKey("2026-06-01")).toBe("2026-06-01");
    expect(weekKey("2026-06-07")).toBe("2026-06-01");
    expect(weekKey("2026-06-08")).toBe("2026-06-08");
  });
});

describe("assertCoachWeeklyHourLimit", () => {
  it("같은 월~일 주의 실근로가 52시간을 넘으면 거부한다", () => {
    const shifts = ["01", "02", "03", "04", "05", "06"].map((day, index) =>
      shift({ id: `s${index}`, coachId: "A", date: `2026-06-${day}` }),
    );

    expect(() => assertCoachWeeklyHourLimit(shifts, "A", "2026-06-06"))
      .toThrow("coach-weekly-hour-limit-exceeded");
  });

  it("다른 코치와 다른 주의 근무는 합산하지 않는다", () => {
    const shifts = [
      ...["01", "02", "03", "04", "05"].map((day, index) =>
        shift({ id: `a${index}`, coachId: "A", date: `2026-06-${day}` }),
      ),
      shift({ id: "b1", coachId: "B", date: "2026-06-06" }),
      shift({ id: "a-next", coachId: "A", date: "2026-06-08" }),
    ];

    expect(() => assertCoachWeeklyHourLimit(shifts, "A", "2026-06-05")).not.toThrow();
  });
});

describe("buildCoachBackfillPlan", () => {
  it("연차로 비는 근무를 같은 조 코치에게 배정하고 다른 조는 제외한다", () => {
    const plan = buildCoachBackfillPlan({
      shifts: [shift({ id: "a1", coachId: "A", coachName: "코치A", date: "2026-06-01" })],
      leaveRequests: [{ coachId: "A", date: "2026-06-01" }],
      coachParams,
      coaches,
      holidaySet: new Set(),
    });
    // A의 근무 삭제 + 연차 마커 + 같은 조(B or D)에게 배정
    expect(plan.removals.map((r) => r.id)).toEqual(["a1"]);
    expect(plan.leaveMarkers).toHaveLength(1);
    expect(plan.leaveMarkers[0]).toMatchObject({ coachId: "A", dayType: "annualLeave" });
    expect(plan.assignments).toHaveLength(1);
    expect(["B", "D"]).toContain(plan.assignments[0].coachId);
    expect(plan.assignments[0].coachId).not.toBe("C"); // 다른 조 제외
    expect(plan.uncovered).toHaveLength(0);
  });

  it("같은 조에서 그 주 근로시간이 가장 적은 코치를 우선 배정한다", () => {
    const plan = buildCoachBackfillPlan({
      shifts: [
        shift({ id: "a1", coachId: "A", coachName: "코치A", date: "2026-06-03" }), // 연차 대상
        shift({ id: "b1", coachId: "B", coachName: "코치B", date: "2026-06-01" }), // B 주 10h
        // D는 이번 주 근무 없음 → 0h
      ],
      leaveRequests: [{ coachId: "A", date: "2026-06-03" }],
      coachParams,
      coaches,
      holidaySet: new Set(),
    });
    expect(plan.assignments).toHaveLength(1);
    expect(plan.assignments[0].coachId).toBe("D"); // 부하 0인 D 우선
  });

  it("주 52시간을 넘기게 되면 배정하지 않고 uncovered로 남긴다", () => {
    // B가 같은 주 6/1~6/5 5근무(50h). A가 6/6 근무를 연차 → B에 넣으면 60h > 52h.
    // D도 같은 주 6/1~6/5 5근무(50h)라 둘 다 초과 → uncovered.
    const bShifts = ["2026-06-01", "2026-06-02", "2026-06-03", "2026-06-04", "2026-06-05"].map((d, i) =>
      shift({ id: `b${i}`, coachId: "B", coachName: "코치B", date: d }),
    );
    const dShifts = ["2026-06-01", "2026-06-02", "2026-06-03", "2026-06-04", "2026-06-05"].map((d, i) =>
      shift({ id: `d${i}`, coachId: "D", coachName: "코치D", date: d }),
    );
    const plan = buildCoachBackfillPlan({
      shifts: [
        shift({ id: "a6", coachId: "A", coachName: "코치A", date: "2026-06-06" }),
        ...bShifts,
        ...dShifts,
      ],
      leaveRequests: [{ coachId: "A", date: "2026-06-06" }],
      coachParams,
      coaches,
      holidaySet: new Set(),
    });
    expect(plan.assignments).toHaveLength(0);
    expect(plan.uncovered).toHaveLength(1);
    expect(plan.uncovered[0]).toMatchObject({ date: "2026-06-06", coachId: "A" });
  });

  it("조(팀) 미설정 코치는 대체 풀이 없어 uncovered로 남긴다", () => {
    const plan = buildCoachBackfillPlan({
      shifts: [shift({ id: "a1", coachId: "A", coachName: "코치A", date: "2026-06-01" })],
      leaveRequests: [{ coachId: "A", date: "2026-06-01" }],
      coachParams: { A: { dailyContractHours: 8, weeklyRestEligible: true } }, // teamId 없음
      coaches,
      holidaySet: new Set(),
    });
    expect(plan.assignments).toHaveLength(0);
    expect(plan.uncovered[0].reason).toContain("조(팀) 미설정");
  });
});
