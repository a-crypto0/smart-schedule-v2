// src/server/routes/schedules.undoPrecondition.test.ts
// 실행 취소의 전제(`domain/schedule/undoPrecondition.ts`)를 실제 근무 라우트(POST·DELETE)로 고정한다 — 되돌릴 근무를 그 사이 누가
// 고쳤으면 409 `schedule-changed-since-edit`로 거부하고 아무것도 쓰지 않는다. 사람이 적는 칸만 견주고, 사회복지사의 범위 밖 근무는
// 견주지 않고 범위 판정(`unassigned-client`)에 맡긴다(내용을 키로 짐작해 볼 수 없게). DB는 가짜(`scheduleRouteFakeDb.ts`).
import { beforeAll, afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/server/firebase/admin", async () => (await import("@/server/schedules/scheduleRouteFakeDb")).fakeAdminModule());
vi.mock("@/server/security/rateLimit", () => ({ consumeMutationRateLimit: async () => {} }));

import { DELETE, POST } from "./schedules";
import { routeFake as mocks, seedSchedule, seedWorld, type Shift } from "@/server/schedules/scheduleRouteFakeDb";
import { scheduleContentKey } from "@/domain/schedule/undoPrecondition";

async function send(method: "POST" | "DELETE", body: unknown, editor: "admin" | "staff" = "admin") {
  const handler = method === "POST" ? POST : DELETE;
  const response = await handler(new NextRequest("https://example.test/api/schedules", {
    method,
    headers: { Authorization: editor === "staff" ? "Bearer staff-1" : "Bearer admin-1", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
  return { status: response.status, body: await response.json() as { error?: string } };
}

const base: Shift = { clientId: "c1", workerId: "w1", service: "활동지원", date: "2026-12-30", startTime: "09:00", endTime: "11:00" };
/** 내가 고친 모습(11:00까지) — 되돌리면 10:00까지로 돌아간다. */
const written = { ...base, note: "" };
const undoTo = { ...base, note: "", endTime: "10:00", undo: true as const };

function savedSchedules() {
  return mocks.committed.filter((write) => write.kind === "set" && write.path.startsWith("schedules/"));
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-18T00:00:00.000Z"));
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(() => seedWorld());

describe("POST /api/schedules — 실행 취소의 전제", () => {
  it("내가 쓴 모습 그대로면 되돌린다", async () => {
    seedSchedule("e1", base);
    const { status } = await send("POST", { items: [{ ...undoTo, id: "e1", ifCurrent: scheduleContentKey(written) }] });
    expect(status).toBe(200);
    expect(savedSchedules().map((write) => write.data)).toEqual([expect.objectContaining({ endTime: "10:00" })]);
  });

  it.each([
    ["시각", { endTime: "12:00" }],
    ["인력", { workerId: "w2" }],
    ["메모", { note: "다른 사람이 적음" }],
    ["2인 동시 지원 표시", { pairSupport: true }],
  ])("그 사이 누가 %s을(를) 바꿨으면 409이고 아무것도 쓰지 않는다", async (_label, change) => {
    seedSchedule("e1", base);
    // 문서를 직접 고친다 — 시드는 메모를 빈 값으로 덮는다.
    mocks.docs.set("schedules/e1", { ...mocks.docs.get("schedules/e1")!, ...change });
    const { status, body } = await send("POST", { items: [{ ...undoTo, id: "e1", ifCurrent: scheduleContentKey(written) }] });
    expect({ status, error: body.error }).toEqual({ status: 409, error: "schedule-changed-since-edit" });
    expect(mocks.committed).toEqual([]);
  });

  it("서버가 다시 계산하는 칸(가산·경고·작성 기록)은 견주지 않는다 — 같은 인력의 다른 근무 저장으로도 바뀐다", async () => {
    seedSchedule("e1", base);
    const doc = mocks.docs.get("schedules/e1")!;
    mocks.docs.set("schedules/e1", { ...doc, bonusHours: 0.5, hasWarning: true, updatedBy: "staff-1", updatedAt: "2026-11-17T00:00:00.000Z" });
    const { status } = await send("POST", { items: [{ ...undoTo, id: "e1", ifCurrent: scheduleContentKey(written) }] });
    expect(status).toBe(200);
  });

  it("전제 없이 다시 보내면(그래도 되돌리기) 판정만 받는다", async () => {
    seedSchedule("e1", { ...base, endTime: "12:00" });
    expect((await send("POST", { items: [{ ...undoTo, id: "e1" }] })).status).toBe(200);
  });

  it("사회복지사의 범위 밖 근무는 견주지 않고 범위 판정이 막는다", async () => {
    seedSchedule("e3", { ...base, clientId: "c3" });
    const { status, body } = await send("POST", {
      items: [{ ...undoTo, clientId: "c3", id: "e3", ifCurrent: "[\"짐작\"]" }],
    }, "staff");
    expect({ status, error: body.error }).toEqual({ status: 403, error: "unassigned-client" });
  });

  it("사회복지사도 담당 근무는 견준다", async () => {
    seedSchedule("e1", { ...base, endTime: "12:00" });
    const { status, body } = await send("POST", { items: [{ ...undoTo, id: "e1", ifCurrent: scheduleContentKey(written) }] }, "staff");
    expect({ status, error: body.error }).toEqual({ status: 409, error: "schedule-changed-since-edit" });
  });

  it("전제가 겹침보다 먼저다 — 바뀐 것을 되돌릴지 사람이 먼저 정한다", async () => {
    seedSchedule("e1", { ...base, endTime: "12:00" });
    seedSchedule("e2", { ...base, clientId: "c2", startTime: "09:30", endTime: "10:30" });
    const { body } = await send("POST", { items: [{ ...undoTo, id: "e1", ifCurrent: scheduleContentKey(written) }] });
    expect(body.error).toBe("schedule-changed-since-edit");
  });

  it.each([
    ["되돌림 표시 없이", { ...undoTo, undo: undefined, id: "e1", ifCurrent: "[]" }],
    ["새 근무에", { ...undoTo, ifCurrent: "[]" }],
    ["빈 키", { ...undoTo, id: "e1", ifCurrent: "" }],
    ["문자열이 아닌 키", { ...undoTo, id: "e1", ifCurrent: 1 }],
  ])("전제는 고치는 근무의 되돌림에만 — %s 보내면 400", async (_label, entry) => {
    seedSchedule("e1", base);
    const { status, body } = await send("POST", { items: [entry] });
    expect({ status, error: body.error }).toEqual({ status: 400, error: "invalid-schedule-input" });
  });
});

describe("DELETE /api/schedules — 실행 취소의 전제(끌기 복사로 만든 근무)", () => {
  it("만든 모습 그대로면 지운다", async () => {
    seedSchedule("e1", base);
    const { status } = await send("DELETE", { ids: ["e1"], ifCurrent: { e1: scheduleContentKey(written) } });
    expect(status).toBe(200);
    expect(mocks.committed.some((write) => write.kind === "delete" && write.path === "schedules/e1")).toBe(true);
  });

  it("그 사이 누가 고쳤으면 409이고 아무것도 지우지 않는다", async () => {
    seedSchedule("e1", { ...base, startTime: "08:00" });
    const { status, body } = await send("DELETE", { ids: ["e1"], ifCurrent: { e1: scheduleContentKey(written) } });
    expect({ status, error: body.error }).toEqual({ status: 409, error: "schedule-changed-since-edit" });
    expect(mocks.committed).toEqual([]);
  });

  it("사회복지사의 범위 밖 근무는 견주지 않고 범위 판정이 막는다", async () => {
    seedSchedule("e3", { ...base, clientId: "c3" });
    const { status, body } = await send("DELETE", { ids: ["e3"], ifCurrent: { e3: "[\"짐작\"]" } }, "staff");
    expect({ status, error: body.error }).toEqual({ status: 403, error: "unassigned-client" });
  });

  it.each([
    ["지울 id 밖의 키", { e2: "[]" }],
    ["배열", ["[]"]],
    ["빈 키", { e1: "" }],
  ])("전제의 모양이 틀리면(%s) 400", async (_label, ifCurrent) => {
    seedSchedule("e1", base);
    const { status, body } = await send("DELETE", { ids: ["e1"], ifCurrent });
    expect({ status, error: body.error }).toEqual({ status: 400, error: "invalid-schedule-ids" });
  });
});
