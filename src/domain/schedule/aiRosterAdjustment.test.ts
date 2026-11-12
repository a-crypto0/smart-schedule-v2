import { describe, expect, it } from "vitest";
import { buildAiRosterAdjustmentPlan } from "./aiRosterAdjustment";
import type { RosterInstruction } from "./rosterInstruction";
import type { AutoRosterInput } from "./autoRosterTypes";
import { validateScheduleInput } from "./scheduleValidation";
import { monthlyUsageToSchedules } from "./monthlyUsage";
import type { Schedule } from "@/types";

function shift(over: Partial<Schedule> = {}): Schedule {
  return { id: "s1", date: "2026-09-02", clientId: "c1", clientName: "대상자", workerId: "w1", workerName: "지원인력",
    service: "돌봄코치", startTime: "15:30", endTime: "19:00", hours: 3.5, note: "기존 메모", createdAt: "", updatedAt: "source-v1", createdBy: "", updatedBy: "", ...over };
}
function input(over: Partial<AutoRosterInput> = {}): AutoRosterInput {
  return { year: 2026, month: 9, clients: [{ id: "c1", name: "대상자", isActive: true, assignedStaffIds: ["w1"], createdAt: "", 돌봄코치AnnualLimit: 240 }],
    workers: [{ id: "w1", name: "지원인력", role: "worker", isActive: true, createdAt: "" }],
    patterns: [], existingSchedules: [shift()], historySchedules: [], workerAxisShifts: [], holidaySet: new Set(), monthHolidayNames: [], unitPrices: [], monthAvailability: undefined, weeklyByWorker: {}, ...over };
}
function instruction(over: Partial<RosterInstruction> = {}): RosterInstruction {
  return { clientId: "c1", workerId: null, service: "돌봄코치", dates: [{ kind: "everyWeekday", weekday: 3 }], action: "extend",
    startTime: null, endTime: null, extraMinutes: 60, sourceText: "수요일 돌봄코치 1시간 늘려줘", ...over };
}

describe("AI 근무표 지시 → 검증된 시나리오 초안", () => {
  it("지정 휴게는 바뀐 시간 안에 남으면 유지하고, 밖으로 밀려나면 뺀다", () => {
    const withBreak = shift({ breakStart: "16:00", breakEnd: "17:00" });
    const extended = buildAiRosterAdjustmentPlan(input({ existingSchedules: [withBreak] }), [instruction({ dates: [{ kind: "day", day: 2 }] })]);
    expect(extended.changes).toHaveLength(1);
    expect(extended.changes[0].after).toMatchObject({ endTime: "20:00", breakStart: "16:00", breakEnd: "17:00" });

    const moved = buildAiRosterAdjustmentPlan(input({ existingSchedules: [withBreak] }), [instruction({
      dates: [{ kind: "day", day: 2 }], action: "setTime", startTime: "09:00", endTime: "12:00", extraMinutes: null,
    })]);
    expect(moved.changes).toHaveLength(1);
    expect(moved.changes[0].after?.startTime).toBe("09:00");
    expect(moved.changes[0].after?.breakStart).toBeUndefined();
    expect(moved.changes[0].after?.breakEnd).toBeUndefined();
    // 저장 경로가 그대로 받아들여야 한다(휴게가 근무 밖이면 invalid-break-time으로 거부된다).
    expect(() => validateScheduleInput(moved.changes[0].after)).not.toThrow();
  });

  it("수요일 실제 근무를 연장하고 인력·메모·원본 id를 보존하며 원본 입력은 바꾸지 않는다", () => {
    const original = input({ existingSchedules: [shift(), shift({ id: "s2", date: "2026-09-09" }), shift({ id: "other", clientId: "c2", workerId: "w2" })] });
    const plan = buildAiRosterAdjustmentPlan(original, [instruction()]);
    expect(plan.changes).toHaveLength(2);
    expect(plan.snapshot).toHaveLength(2);
    expect(plan.snapshot.every((schedule) => schedule.endTime === "20:00" && schedule.hours === 4 && schedule.note === "기존 메모")).toBe(true);
    expect(plan.snapshot.map((schedule) => validateScheduleInput(schedule).id)).toEqual(["s1", "s2"]);
    expect(original.existingSchedules[0].endTime).toBe("19:00");
    expect(plan.skipped).toHaveLength(3); // 16·23·30일에는 변경할 근무가 없음
  });

  it("다른 대상자 인력축 근무와 겹치는 연장은 원본 그대로 남긴다", () => {
    const plan = buildAiRosterAdjustmentPlan(input({ workerAxisShifts: [{ id: "outside", date: "2026-09-02", workerId: "w1", service: "활동지원", startTime: "19:00", endTime: "21:00", hours: 2 }] }), [instruction()]);
    expect(plan.changes).toEqual([]);
    expect(plan.snapshot[0].endTime).toBe("19:00");
    expect(plan.skipped[0].reason).toContain("시간이 겹칩니다");
  });

  it("다른 대상자의 바우처 사용량을 요청 대상자의 사용량에 합산하지 않는다", () => {
    const base = input();
    const otherClient = { ...base.clients[0], id: "c2", name: "다른 대상자" };
    const plan = buildAiRosterAdjustmentPlan(input({ clients: [...base.clients, otherClient], existingSchedules: [shift(),
      ...Array.from({ length: 19 }, (_, n) => shift({ id: `other${n}`, clientId: "c2", workerId: "w2", date: `2026-09-${String(n + 3).padStart(2, "0")}`, startTime: "09:00", endTime: "12:00", hours: 3 })),
    ] }), [instruction()]);
    expect(plan.changes).toHaveLength(1);
    expect(plan.snapshot.find((s) => s.id === "s1")?.endTime).toBe("20:00");
  });

  it("원본 시간은 뺀 뒤 주간 한도를 검사한다", () => {
    const base = input({ workerAxisShifts: [
      { id: "s1", date: "2026-09-02", workerId: "w1", service: "돌봄코치", startTime: "15:30", endTime: "19:00", hours: 3.5 },
      { id: "busy", date: "2026-08-31", workerId: "w1", service: "활동지원", startTime: "00:00", endTime: "23:00", hours: 48.5 },
    ] });
    expect(buildAiRosterAdjustmentPlan(base, [instruction({ extraMinutes: 30 })]).changes).toHaveLength(1); // 휴게 공제 후 48.5 + 3.5 = 52
    expect(buildAiRosterAdjustmentPlan(base, [instruction({ extraMinutes: 60 })]).skipped[0].reason).toContain("주간");
  });

  it("연간 사용량 요약은 예산에 반영하지만 지원인력·시간으로 학습하지 않는다", () => {
    const plan = buildAiRosterAdjustmentPlan(input({ historySchedules: monthlyUsageToSchedules([{ clientId: "c1", service: "돌봄코치", month: "2026-08", hours: 237, bonusHours: 0 }]) }), [instruction()]);
    expect(plan.changes).toEqual([]);
    expect(plan.skipped[0].reason).toContain("연간 한도");
  });

  it("월 59시간을 넘는 연장은 제외한다", () => {
    const plan = buildAiRosterAdjustmentPlan(input({ existingSchedules: [shift(),
      ...Array.from({ length: 18 }, (_, n) => shift({ id: `full${n}`, date: `2026-09-${String(n + 3).padStart(2, "0")}`, workerId: "w2", hours: 3, startTime: "09:00", endTime: "12:00" })),
      shift({ id: "last", date: "2026-09-25", workerId: "w2", hours: 1.5, startTime: "09:00", endTime: "10:30" }),
    ] }), [instruction()]);
    expect(plan.changes).toEqual([]);
    expect(plan.skipped[0].reason).toContain("바우처");
  });

  it("과거 월 요약에 포함된 경계 근무를 연간 사용량에 중복 합산하지 않는다", () => {
    const plan = buildAiRosterAdjustmentPlan(input({
      historySchedules: monthlyUsageToSchedules([{ clientId: "c1", service: "돌봄코치", month: "2026-08", hours: 235, bonusHours: 0 }]),
      existingSchedules: [shift(), shift({ id: "boundary", date: "2026-08-31", workerId: "w2" })],
    }), [instruction()]);
    expect(plan.changes).toHaveLength(1);
    expect(plan.snapshot[0].endTime).toBe("20:00");
  });

  it("날짜·인력·시간을 지정한 추가는 가능한 근무로 만들고 가용성 밖이면 제외한다", () => {
    const request = instruction({ action: "add", dates: [{ kind: "day", day: 3 }], startTime: "10:00", endTime: "12:00", extraMinutes: null });
    const plan = buildAiRosterAdjustmentPlan(input(), [request]);
    expect(plan.changes[0].kind).toBe("add");
    expect(plan.snapshot[1].workerId).toBe("w1");
    expect(validateScheduleInput(plan.snapshot[1]).date).toBe("2026-09-03");
    const unavailable = buildAiRosterAdjustmentPlan(input({ weeklyByWorker: { w1: { 3: [{ startTime: "00:00", endTime: "23:00" }] } } }), [request]);
    expect(unavailable.changes).toEqual([]);
    expect(unavailable.skipped[0].reason).toContain("근무할 수 없는");
  });

  it("삭제는 요청 날짜의 근무만 초안에서 빼고 실제 입력은 보존한다", () => {
    const original = input({ existingSchedules: [shift(), shift({ id: "thu", date: "2026-09-03" })] });
    const plan = buildAiRosterAdjustmentPlan(original, [instruction({ action: "remove", extraMinutes: null })]);
    expect(plan.snapshot.map((schedule) => schedule.id)).toEqual(["thu"]);
    expect(plan.changes[0].before?.id).toBe("s1");
    expect(original.existingSchedules).toHaveLength(2);
  });

  it("조회하지 않은 다음 달 가용성에 의존하는 월말 야간 연장은 제안하지 않는다", () => {
    const original = shift({ date: "2026-09-30", startTime: "20:00", endTime: "23:00", hours: 3 });
    const plan = buildAiRosterAdjustmentPlan(input({ existingSchedules: [original] }), [instruction({ dates: [{ kind: "day", day: 30 }], extraMinutes: 120 })]);
    expect(plan.changes).toEqual([]);
    expect(plan.snapshot[0].endTime).toBe("23:00");
    expect(plan.skipped[0].reason).toContain("다음 달");
  });

  it("여러 교대와 미등록 인력은 임의로 선택하지 않는다", () => {
    const multi = buildAiRosterAdjustmentPlan(input({ existingSchedules: [shift(), shift({ id: "s2", startTime: "08:00", endTime: "10:00" })] }), [instruction()]);
    expect(multi.changes).toEqual([]);
    expect(multi.skipped[0].reason).toContain("여러 근무");
    expect(() => buildAiRosterAdjustmentPlan(input(), [instruction({ workerId: "unknown" })])).toThrow("ai-roster-invalid-output");
  });
});
