// src/domain/roster/rosterInstruction.test.ts
import { describe, expect, it } from "vitest";
import { ROSTER_CLIENT_NAME_REQUIRED, rosterClientsToSend, validateRosterInstructionResult } from "./rosterInstruction";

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

// 사용자 결정 2026-11-30: 대상자 이름이 가장 민감하다 — 여럿 골랐으면 요청 글에 이름이 나온 대상자만 Gemini로 보낸다.
describe("rosterClientsToSend — Gemini로 보낼 대상자", () => {
  const clients = [{ id: "a", name: "김지원" }, { id: "b", name: "이수민" }, { id: "c", name: "박하늘" }];

  it("한 명만 골랐으면 글에 이름이 없어도 그 사람을 보낸다", () => {
    expect(rosterClientsToSend("수요일 돌봄코치를 1시간 늘려줘", [clients[0]])).toEqual([clients[0]]);
  });

  it("여럿 골랐으면 글에 이름이 나온 사람만 보낸다 — 성을 뺀 이름도 알아본다", () => {
    expect(rosterClientsToSend("김지원 수요일 1시간 늘려줘", clients)).toEqual([clients[0]]);
    expect(rosterClientsToSend("하늘 님 목요일 빼 주고 이수민 금요일 30분 늘려줘", clients)).toEqual([clients[1], clients[2]]);
  });

  // 리뷰에서 찾은 잘못 걸림: '지원'은 흔한 이름이라 '활동지원'·'지원인력'만 적어도 김지원 님이 보낼 명단에 들어갔다.
  it("서비스 이름·'지원인력'·'2인 지원'·'지원 시간' 속 '지원'은 김지원 님으로 보지 않는다", () => {
    expect(rosterClientsToSend("모든 대상자의 활동지원을 수요일 30분 늘려줘", clients)).toEqual([]);
    expect(rosterClientsToSend("지원인력 박철수를 수요일 13시부터 15시로 바꿔줘", clients)).toEqual([]);
    expect(rosterClientsToSend("수요일 2인 동시 지원을 빼 줘", clients)).toEqual([]);
    expect(rosterClientsToSend("수요일 지원 시간을 30분 늘려줘", clients)).toEqual([]);
    // 이름이 따로 나오면 그대로 찾는다
    expect(rosterClientsToSend("지원 님 활동지원을 수요일 30분 늘려줘", clients)).toEqual([clients[0]]);
    expect(rosterClientsToSend("김지원 인력을 바꿔줘", clients)).toEqual([clients[0]]);
  });

  it("여럿 골랐는데 글에 아무 대상자 이름이 없으면 빈 명단이다 — 보내지 않고 이름을 묻는다", () => {
    expect(rosterClientsToSend("모든 대상자의 수요일을 30분 늘려줘", clients)).toEqual([]);
    expect(ROSTER_CLIENT_NAME_REQUIRED).toContain("대상자 이름을 적어 주세요");
  });
});
