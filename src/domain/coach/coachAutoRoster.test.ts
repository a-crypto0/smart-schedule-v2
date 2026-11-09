import { describe, expect, it } from "vitest";
import {
  assertCoachWeeklyHourLimit,
  buildCoachBackfillPlan,
  coachBackfillAdjacentRanges,
  weekKey,
} from "@/domain/coach/coachAutoRoster";
import { getMonthRange, shiftDate } from "@/domain/shared/dateHelpers";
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

// A2-003 — 서버(/api/house-coach-shifts)는 저장 날짜가 속한 월~일 주 전체로 52시간을 막는다.
// 계획이 이번 달 근무만 보면 달 경계 주에서 "계획 통과 → 저장 거부"가 되고, 예전 적용 순서(삭제 먼저)
// 때문에 원래 근무 삭제만 남았다. 계획 입력 범위가 서버 판정 범위를 덮어야 한다.
describe("coachBackfillAdjacentRanges — 달 경계 주 (A2-003)", () => {
  it("이번 달 첫 주의 월요일부터 전날까지, 마지막 날 다음 날부터 그 주 일요일까지를 더 읽는다", () => {
    // 2026-10-01은 목요일, 10-31은 토요일
    expect(coachBackfillAdjacentRanges(2026, 10)).toEqual([
      { from: "2026-09-28", to: "2026-09-30" },
      { from: "2026-11-01", to: "2026-11-01" },
    ]);
  });

  it("월요일에 시작하는 달도 전날 야간 겹침용으로 전날 하루를, 일요일에 끝나는 달도 다음 날 하루를 읽는다", () => {
    // 2026-06-01은 월요일, 2026-05-31은 일요일
    expect(coachBackfillAdjacentRanges(2026, 6)[0]).toEqual({ from: "2026-05-31", to: "2026-05-31" });
    expect(coachBackfillAdjacentRanges(2026, 5)[1]).toEqual({ from: "2026-06-01", to: "2026-06-01" });
  });

  // 읽기 담당이 재현한 구성: 코치 B가 9/28~9/30과 10/1에 12시간씩(48시간), 10/2 A 연차의 5시간 대체.
  const d12 = (id: string, coachId: string, date: string) =>
    shift({ id, coachId, coachName: coachId === "B" ? "코치B" : "코치A", date, shiftCode: "D12", startTime: "08:00", endTime: "21:00", isOvernightEnd: false, breakMinutes: 60, nightBreakMinutes: 0 });
  const database = [
    d12("b0928", "B", "2026-09-28"),
    d12("b0929", "B", "2026-09-29"),
    d12("b0930", "B", "2026-09-30"),
    d12("b1001", "B", "2026-10-01"),
    shift({ id: "a1002", coachId: "A", date: "2026-10-02", shiftCode: "D5", startTime: "09:00", endTime: "14:00", isOvernightEnd: false, breakMinutes: 0, nightBreakMinutes: 0 }),
  ];
  const twoCoaches = [{ id: "A", name: "코치A" }, { id: "B", name: "코치B" }];
  const inRange = (from: string, to: string) => database.filter((s) => s.date >= from && s.date <= to);
  const plan = (shifts: HouseCoachShift[]) => buildCoachBackfillPlan({
    shifts,
    leaveRequests: [{ coachId: "A", date: "2026-10-02" }],
    coachParams: { A: params("T1"), B: params("T1") },
    coaches: twoCoaches,
    holidaySet: new Set(),
  });
  // 서버가 그 저장에서 읽는 범위(weekKey ~ +6일)로 52시간을 다시 판정한다.
  const serverAccepts = (assignment: { coachId: string; date: string }, planned: HouseCoachShift[]) => {
    const from = weekKey(assignment.date);
    const weekly = [...inRange(from, shiftDate(from, 6)), ...planned];
    try { assertCoachWeeklyHourLimit(weekly, assignment.coachId, assignment.date); return true; } catch { return false; }
  };

  it("이번 달만 보던 계획은 B에게 배정했지만, 서버의 주 판정으로는 53시간이라 거부된다 (예전 동작)", () => {
    const month = getMonthRange(2026, 10);
    const old = plan(inRange(month.from, month.to));
    expect(old.assignments.map((a) => a.coachId)).toEqual(["B"]);
    const planned = old.assignments.map((a, index) => ({ ...a, id: `p${index}`, createdAt: "", updatedAt: "" }));
    expect(serverAccepts(old.assignments[0], planned)).toBe(false);
  });

  it("앞뒤 범위까지 넣으면 계획도 52시간 초과로 보고 빈칸으로 남긴다 — 저장과 같은 판정", () => {
    const month = getMonthRange(2026, 10);
    const shifts = [
      ...inRange(month.from, month.to),
      ...coachBackfillAdjacentRanges(2026, 10).flatMap(({ from, to }) => inRange(from, to)),
    ];
    const next = plan(shifts);
    expect(next.assignments).toEqual([]);
    expect(next.uncovered).toEqual([expect.objectContaining({ date: "2026-10-02", coachId: "A" })]);
    expect(next.uncovered[0].reason).toContain("52시간");
  });
});
