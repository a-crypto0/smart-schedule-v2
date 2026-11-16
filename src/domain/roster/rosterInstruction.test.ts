import { describe, expect, it } from "vitest";
import { validateRosterInstructionResult } from "./rosterInstruction";

const instruction = { clientId: "c1", workerId: null, service: "돌봄코치", dates: [{ kind: "everyWeekday", weekday: 3 }], action: "extend", startTime: null, endTime: null, extraMinutes: 60, sourceText: "수요일 돌봄코치를 1시간 늘려줘" };
const validate = (value: unknown) => validateRosterInstructionResult(value, new Set(["c1"]), new Set(["w1"]));

describe("roster instruction validation", () => {
  it("수요일의 기존 돌봄코치 연장을 해석한다", () => {
    expect(validate({ instructions: [instruction], clarification: "" }).instructions[0]).toEqual(instruction);
  });
  it("정보가 부족하면 확인 질문을 받는다", () => {
    expect(validate({ instructions: [], clarification: "몇 분 늘릴까요?" })).toEqual({ instructions: [], clarification: "몇 분 늘릴까요?" });
  });
  it.each([
    { clientId: "unknown" }, { workerId: "unknown" }, { service: "unknown" }, { action: "unknown" },
    { extraMinutes: 0 }, { extraMinutes: 721 }, { extraMinutes: 1.5 }, { extraMinutes: null },
    { dates: [{ kind: "everyWeekday", weekday: 7 }] }, { dates: [{ kind: "dayRange", fromDay: 20, toDay: 1 }] },
    { dates: [{ kind: "day", day: 10, workerId: "w1" }] }, { dates: [] }, { sourceText: "" },
    { startTime: "09:00" }, { unexpected: true },
  ])("잘못된 지시를 버리거나 강등하지 않고 거부한다: %j", (patch) => {
    expect(() => validate({ instructions: [instruction, { ...instruction, ...patch }], clarification: "" })).toThrow("ai-roster-invalid-output");
  });
  it("지시가 10건을 넘으면 잘라내지 않고 거부한다", () => {
    expect(() => validate({ instructions: Array(11).fill(instruction), clarification: "" })).toThrow("ai-roster-invalid-output");
  });
  it("제공자 스키마와 별개로 날짜 표현은 31건까지만 허용한다", () => {
    const dates = Array.from({ length: 31 }, (_, index) => ({ kind: "day", day: index + 1 }));
    expect(validate({ instructions: [{ ...instruction, dates }], clarification: "" }).instructions[0].dates).toHaveLength(31);
    expect(() => validate({ instructions: [{ ...instruction, dates: [...dates, { kind: "day", day: 1 }] }], clarification: "" })).toThrow("ai-roster-invalid-output");
  });
  it("확인 질문과 일부 지시가 섞이면 적용 가능한 결과로 보지 않는다", () => {
    expect(() => validate({ instructions: [instruction], clarification: "대상자를 확인하세요" })).toThrow("ai-roster-invalid-output");
  });
  it.each([null, { instructions: [] }, { instructions: [], clarification: "" }, { instructions: [], clarification: "확인", extra: 1 }])("결과 봉투도 검증한다: %j", (value) => {
    expect(() => validate(value)).toThrow("ai-roster-invalid-output");
  });
  it("당일 시작/종료 변경만 허용한다", () => {
    const setTime = { ...instruction, action: "setTime", startTime: "09:00", endTime: "18:00", extraMinutes: null };
    expect(validate({ instructions: [setTime], clarification: "" }).instructions[0]).toEqual(setTime);
    for (const patch of [{ startTime: null }, { endTime: "08:00" }, { endTime: "25:00" }, { endTime: "09:00" }]) {
      expect(() => validate({ instructions: [{ ...setTime, ...patch }], clarification: "" })).toThrow("ai-roster-invalid-output");
    }
  });
  it("삭제에는 시간이 필요 없다", () => {
    const remove = { ...instruction, action: "remove", extraMinutes: null };
    expect(validate({ instructions: [remove], clarification: "" }).instructions[0]).toEqual(remove);
  });
});
