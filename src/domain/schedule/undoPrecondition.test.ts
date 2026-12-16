// src/domain/schedule/undoPrecondition.test.ts
// 실행 취소 전제의 키·범위·본문 모양. 라우트로 도는 것은 `server/routes/schedules.undoPrecondition.test.ts`·`server/routes/todos.test.ts`.
import { describe, expect, it } from "vitest";
import {
  MAX_CONTENT_KEY_LENGTH,
  firstChangedSinceEdit,
  isContentKey,
  parseDeleteContentKeys,
  scheduleContentKey,
  scheduleSaveExpectations,
  todoContentKey,
  writtenTodoContent,
} from "@/domain/schedule/undoPrecondition";
import { MAX_NOTE_LENGTH } from "@/domain/shared/inputLimits";

const content = {
  date: "2026-12-30", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "11:00", note: "",
};

describe("scheduleContentKey", () => {
  it("없는 표시·메모는 false·빈 값과 같다 — 서버는 표시가 true일 때만 싣고 옛 문서에는 메모가 없다", () => {
    expect(scheduleContentKey({ ...content, note: undefined, isOvernightEnd: false, pairSupport: false })).toBe(scheduleContentKey(content));
  });

  it.each([
    ["date", "2026-12-31"], ["clientId", "c2"], ["service", "자부담"], ["workerId", "w2"],
    ["startTime", "08:00"], ["endTime", "12:00"], ["note", "메모"], ["isOvernightEnd", true], ["pairSupport", true],
  ])("사람이 적는 칸 %s가 바뀌면 키가 바뀐다", (field, value) => {
    expect(scheduleContentKey({ ...content, [field]: value })).not.toBe(scheduleContentKey(content));
  });

  it("가장 긴 메모를 JSON이 부풀려도 상한 안이다", () => {
    expect(isContentKey(scheduleContentKey({ ...content, note: "\u0001".repeat(MAX_NOTE_LENGTH) }))).toBe(true);
    expect(isContentKey("x".repeat(MAX_CONTENT_KEY_LENGTH + 1))).toBe(false);
    expect(isContentKey("")).toBe(false);
  });
});

describe("writtenTodoContent — 서버가 문서에 적는 칸", () => {
  it("완료 표시·공개 범위가 빠지면 지금 값을 지키고, 내용은 앞뒤 공백을 뗀다", () => {
    expect(writtenTodoContent({ date: "2026-11-20", clientId: "c1", content: " 상담 " }, { isDone: true, visibleToWorkers: true }))
      .toEqual({ date: "2026-11-20", clientId: "c1", content: "상담", isDone: true, visibleToWorkers: true });
  });

  it("새 할 일은 미완료·사회복지사만, 센터 공통 할 일은 공개를 보내도 닫는다", () => {
    expect(writtenTodoContent({ date: "2026-11-20", clientId: "c1", content: "상담" }, undefined))
      .toMatchObject({ isDone: false, visibleToWorkers: false });
    expect(writtenTodoContent({ date: "2026-11-20", clientId: null, content: "회의", visibleToWorkers: true }, undefined))
      .toMatchObject({ visibleToWorkers: false });
  });

  it("시각은 둘 다 있을 때만 싣는다", () => {
    expect(writtenTodoContent({ date: "2026-11-20", clientId: "c1", content: "상담", startTime: "10:00" }, undefined))
      .not.toHaveProperty("startTime");
  });

  it("키는 같은 모습이면 같다", () => {
    const stored = { date: "2026-11-20", clientId: "c1", content: "상담", isDone: false, visibleToWorkers: false };
    expect(todoContentKey(writtenTodoContent({ date: "2026-11-20", clientId: "c1", content: "상담 " }, stored))).toBe(todoContentKey(stored));
  });
});

describe("firstChangedSinceEdit", () => {
  const clients = new Map([
    ["c1", { isActive: true, assigneeIds: ["staff-1"] }],
    ["c3", { isActive: true, assigneeIds: ["staff-2"] }],
    ["c5", { isActive: false, assigneeIds: ["staff-1"] }],
  ]);
  const staff = { uid: "staff-1", role: "staff" as const };
  const admin = { uid: "admin-1", role: "admin" as const };
  const changed = (clientIds: (string | null)[]) => [{ id: "s1", expected: "a", current: "b", clientIds }];

  it("관리자는 모두 견준다", () => {
    expect(firstChangedSinceEdit(changed(["c3", null]), admin, clients)).toBe("s1");
  });

  it.each([
    ["담당 밖 대상자", ["c3"]],
    ["옮겨 갈 대상자만 담당 밖", ["c1", "c3"]],
    ["지운 담당 대상자", ["c5"]],
    ["문서 없는 대상자", ["c9"]],
    ["센터 공통", [null]],
  ])("사회복지사는 %s에 걸친 문서를 견주지 않는다 — 뒤 판정이 막는다", (_label, clientIds) => {
    expect(firstChangedSinceEdit(changed(clientIds), staff, clients)).toBeNull();
  });

  it("사회복지사도 담당 대상자의 문서는 견준다", () => {
    expect(firstChangedSinceEdit(changed(["c1"]), staff, clients)).toBe("s1");
    expect(firstChangedSinceEdit([{ id: "s1", expected: "a", current: "a", clientIds: ["c1"] }], staff, clients)).toBeNull();
  });
});

describe("scheduleSaveExpectations", () => {
  it("전제가 있고 수정 전 문서가 있는 항목만 — 지금 대상자와 옮겨 갈 대상자를 함께 본다", () => {
    const existing = new Map([["s1", { ...content, clientId: "c3" }]]);
    expect(scheduleSaveExpectations([
      { id: "s1", clientId: "c1", ifCurrent: "k" },
      { id: "s1", clientId: "c1" },
      { clientId: "c1" },
    ], existing)).toEqual([{ id: "s1", expected: "k", current: scheduleContentKey({ ...content, clientId: "c3" }), clientIds: ["c1", "c3"] }]);
  });
});

describe("parseDeleteContentKeys", () => {
  it("없으면 빈 표, 지울 id의 키만 받는다", () => {
    expect(parseDeleteContentKeys(undefined, ["s1"])).toEqual(new Map());
    expect(parseDeleteContentKeys({ s1: "k" }, ["s1", "s2"])).toEqual(new Map([["s1", "k"]]));
  });

  it.each([
    ["null", null], ["배열", ["k"]], ["문자열", "k"], ["지울 id 밖", { s2: "k" }], ["빈 키", { s1: "" }], ["숫자 키", { s1: 1 }],
    ["__proto__", JSON.parse("{\"__proto__\":\"k\"}")],
  ])("모양이 틀리면 null — %s", (_label, value) => {
    expect(parseDeleteContentKeys(value, ["s1"])).toBeNull();
  });
});
