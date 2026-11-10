// src/server/routes/todos.visibility.test.ts
// 할 일 공개 범위(B5-013) — 기본은 사회복지사만, 체크하면 담당 지원인력에게도. 저장은 문서를 통째로 바꾸므로
// (`transaction.set`) 값이 빠지면 공개가 조용히 닫히거나 열린다. 그래서 저장값을 이 라우트가 정한다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

type Data = Record<string, unknown>;

const state = vi.hoisted(() => ({
  docs: new Map<string, Data>(),
  writes: [] as Array<{ path: string; data: Data }>,
  editor: { uid: "staff-1", name: "복지", role: "staff" as "admin" | "staff" },
}));

vi.mock("@/server/firebase/admin", () => {
  let autoId = 0;
  const ref = (collection: string, id?: string) => {
    const docId = id ?? `auto-${++autoId}`;
    return { id: docId, path: `${collection}/${docId}` };
  };
  return {
    requireScheduleEditor: async () => state.editor,
    getAdminDb: () => ({
      collection: (name: string) => ({ doc: (id?: string) => ref(name, id) }),
      runTransaction: async (fn: (tx: unknown) => Promise<void>) => fn({
        getAll: async (...refs: Array<{ id: string; path: string }>) => refs.map((r) => ({
          id: r.id,
          exists: state.docs.has(r.path),
          data: () => state.docs.get(r.path),
        })),
        set: (r: { path: string }, data: Data) => { state.writes.push({ path: r.path, data }); },
      }),
    }),
  };
});

import { POST } from "./todos";

function post(items: unknown[]): NextRequest {
  return new NextRequest("https://example.test/api/todos", {
    method: "POST",
    headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
    body: JSON.stringify({ items }),
  });
}

const todoWrites = () => state.writes.filter((write) => write.path.startsWith("todos/")).map((write) => write.data);
const auditWrites = () => state.writes.filter((write) => write.path.startsWith("auditLogs/")).map((write) => write.data);

const item = (over: Data = {}) => ({ date: "2026-11-10", clientId: "c1", content: "보호자 상담", ...over });

describe("POST /api/todos — 공개 범위(visibleToWorkers)", () => {
  beforeEach(() => {
    state.docs = new Map([
      ["clients/c1", { name: "김대상", isActive: true, assignedStaffIds: ["staff-1", "w1"] }],
    ]);
    state.writes = [];
    state.editor = { uid: "staff-1", name: "복지", role: "staff" };
  });

  it("값을 주지 않은 새 할 일은 사회복지사만 공개(false)로 저장한다", async () => {
    expect((await POST(post([item()]))).status).toBe(200);
    expect(todoWrites()[0]).toMatchObject({ visibleToWorkers: false });
  });

  it("체크하면 true로 저장하고 변경 이력에도 남긴다", async () => {
    expect((await POST(post([item({ visibleToWorkers: true })]))).status).toBe(200);
    expect(todoWrites()[0]).toMatchObject({ visibleToWorkers: true });
    expect(auditWrites()[0]).toMatchObject({ summary: { visibleToWorkers: true } });
  });

  it("수정에서 값이 빠지면 기존 값을 지킨다 — 끌어 옮기기가 공개를 닫지 않는다", async () => {
    state.docs.set("todos/t1", { ...item(), clientName: "김대상", isDone: false, visibleToWorkers: true, createdBy: "staff-1" });
    expect((await POST(post([item({ id: "t1", date: "2026-11-11" })]))).status).toBe(200);
    expect(todoWrites()[0]).toMatchObject({ date: "2026-11-11", visibleToWorkers: true });
  });

  it("수정에서 체크를 풀면 false로 닫는다", async () => {
    state.docs.set("todos/t1", { ...item(), clientName: "김대상", isDone: false, visibleToWorkers: true, createdBy: "staff-1" });
    await POST(post([item({ id: "t1", visibleToWorkers: false })]));
    expect(todoWrites()[0]).toMatchObject({ visibleToWorkers: false });
  });

  it("필드가 없던 기존 할 일을 고쳐도 사회복지사만 공개로 남는다", async () => {
    state.docs.set("todos/t1", { ...item(), clientName: "김대상", isDone: false, createdBy: "staff-1" });
    await POST(post([item({ id: "t1", content: "고친 내용" })]));
    expect(todoWrites()[0]).toMatchObject({ content: "고친 내용", visibleToWorkers: false });
  });

  it("센터 공통 할 일은 체크해도 false다 — 지원인력이 볼 길이 없다", async () => {
    state.editor = { uid: "admin-1", name: "관리", role: "admin" };
    expect((await POST(post([item({ clientId: null, visibleToWorkers: true })]))).status).toBe(200);
    expect(todoWrites()[0]).toMatchObject({ clientId: null, visibleToWorkers: false });
  });

  it.each(["yes", 1, null])("불리언이 아니면(%j) 400이고 아무것도 쓰지 않는다", async (value) => {
    const response = await POST(post([item({ visibleToWorkers: value })]));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid-todo-input" });
    expect(state.writes).toEqual([]);
  });
});
