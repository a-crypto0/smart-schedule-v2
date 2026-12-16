// src/server/routes/todos.test.ts
// 할 일 저장·삭제(A3-008) — 사회복지사는 **담당 대상자**의 할 일만 만들고·옮기고·지운다(센터 공통 할 일은 관리자만). 요청은 한 트랜잭션이라
// 한 항목이라도 막히면 아무것도 쓰지 않는다. 지운(비활성) 담당 대상자는 사회복지사에게 없는 대상자다 — 그 할 일을 옮기거나 지우면 404
// client-not-found(사용자 결정 2026-11-25), 범위(담당) 밖은 지웠든 없든 403 unassigned-client(설계 D3-05 — 범위를 먼저 본다),
// 지운 대상자에게 저장하면 누구나 400 invalid-client.
// 공개 범위(visibleToWorkers)는 `todos.visibility.test.ts`, 역할 행렬은 `editRoutes.access.test.ts`.
// 인증 경계는 진짜이고 Admin SDK만 메모리 대역이다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("firebase-admin/app", async () => (await import("@/server/firebase/fakeFirebaseAdmin")).fakeAppModule);
vi.mock("firebase-admin/auth", async () => (await import("@/server/firebase/fakeFirebaseAdmin")).fakeAuthModule);
vi.mock("@/server/firebase/firestore", async (importOriginal) => ({
  ...await importOriginal<object>(),
  getFirestore: (await import("@/server/firebase/fakeFirebaseAdmin")).fakeGetFirestore,
}));

import { fakeFirebase, fakeWritesTo, resetFakeFirebase, seedFakeUser } from "@/server/firebase/fakeFirebaseAdmin";
import { invalidateMaintenanceFlagCache } from "@/server/firebase/admin";
import { DELETE, POST } from "./todos";
import { todoContentKey } from "@/domain/schedule/undoPrecondition";

const ADMIN = "Bearer admin";
const STAFF = "Bearer staff1";

function send(method: "POST" | "DELETE", body: unknown, authorization = STAFF): Promise<Response> {
  const request = new NextRequest("https://example.test/api/todos", {
    method,
    headers: { Authorization: authorization, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return method === "POST" ? POST(request) : DELETE(request);
}

const item = (over: Record<string, unknown> = {}) => ({ date: "2026-11-20", clientId: "mine", content: "보호자 상담", ...over });
const STORED = { date: "2026-11-20", content: "상담", isDone: false, visibleToWorkers: false, createdBy: "admin", createdAt: "2026-11-01T00:00:00.000Z" };

async function expectRejected(response: Response, status: number, code: string) {
  expect({ status: response.status, body: await response.json() }).toEqual({ status, body: { error: code } });
  // 한 트랜잭션 — 막히면 할 일도 감사 로그도 쓰지 않는다.
  expect(fakeFirebase.writes).toEqual([]);
}

beforeEach(() => {
  invalidateMaintenanceFlagCache();
  resetFakeFirebase();
  seedFakeUser("admin", ["admin"]);
  seedFakeUser("staff1", ["staff"], { team: "1팀" });
  // mine: staff1 담당 · other: 다른 사회복지사 담당 · same-team: staff1과 같은 1팀이지만 담당 밖 · gone: staff1 담당이지만 지운 대상자.
  fakeFirebase.docs.set("clients/mine", { name: "김담당", isActive: true, assigneeIds: ["staff1"] });
  fakeFirebase.docs.set("clients/other", { name: "박남의", isActive: true, assigneeIds: ["staff2"] });
  fakeFirebase.docs.set("clients/same-team", { name: "정같팀", team: "1팀", isActive: true, assigneeIds: ["staff2"] });
  fakeFirebase.docs.set("todos/t-same-team", { ...STORED, clientId: "same-team", clientName: "정같팀" });
  fakeFirebase.docs.set("clients/gone", { name: "이지움", isActive: false, assigneeIds: ["staff1"] });
  fakeFirebase.docs.set("todos/t-mine", { ...STORED, clientId: "mine", clientName: "김담당" });
  fakeFirebase.docs.set("todos/t-other", { ...STORED, clientId: "other", clientName: "박남의" });
  fakeFirebase.docs.set("todos/t-center", { ...STORED, clientId: null, clientName: "" });
  // 지운 대상자의 할 일 — staff1 담당(gone)·담당 밖(gone-other), 문서가 없는 대상자(nobody).
  fakeFirebase.docs.set("clients/gone-other", { name: "최지움", isActive: false, assigneeIds: ["staff2"] });
  fakeFirebase.docs.set("todos/t-gone", { ...STORED, clientId: "gone", clientName: "이지움" });
  fakeFirebase.docs.set("todos/t-gone-other", { ...STORED, clientId: "gone-other", clientName: "최지움" });
  fakeFirebase.docs.set("todos/t-orphan", { ...STORED, clientId: "nobody", clientName: "없음" });
});

describe("POST /api/todos — 사회복지사는 담당 대상자의 할 일만", () => {
  it("담당 대상자의 새 할 일 — 대상자 이름은 문서에서, 작성자·완료 여부는 서버가 정해 감사 로그와 함께 쓴다", async () => {
    expect((await send("POST", { items: [item({ clientName: "가짜 이름" })] })).status).toBe(200);
    const [todo] = fakeWritesTo("todos/");
    expect(todo.data).toMatchObject({ clientId: "mine", clientName: "김담당", content: "보호자 상담", isDone: false, createdBy: "staff1", updatedBy: "staff1" });
    expect(fakeWritesTo("auditLogs/").map((write) => write.data?.action)).toEqual(["todo.create"]);
  });

  it.each([
    ["담당이 아닌 대상자", item({ clientId: "other" })],
    ["센터 공통(대상자 없음)", item({ clientId: null })],
  ])("%s의 할 일은 403 unassigned-client", async (_label, body) => {
    await expectRejected(await send("POST", { items: [body] }), 403, "unassigned-client");
  });

  it("남의 담당 할 일을 내 담당 대상자로 옮겨 가져올 수 없다(수정 전 대상자도 본다)", async () => {
    await expectRejected(await send("POST", { items: [item({ id: "t-other" })] }), 403, "unassigned-client");
  });

  it("한 항목이라도 막히면 같은 요청의 다른 항목도 쓰지 않는다", async () => {
    await expectRejected(await send("POST", { items: [item(), item({ clientId: "other" })] }), 403, "unassigned-client");
  });

  it("관리자는 센터 공통 할 일을 만든다(대상자 이름 없음)", async () => {
    expect((await send("POST", { items: [item({ clientId: null })] }, ADMIN)).status).toBe(200);
    expect(fakeWritesTo("todos/")[0].data).toMatchObject({ clientId: null, clientName: "", createdBy: "admin" });
  });

  it.each([STAFF, ADMIN])("지운 대상자에게 새 할 일을 달 수 없다(%s) — 400 invalid-client", async (authorization) => {
    await expectRejected(await send("POST", { items: [item({ clientId: "gone" })] }, authorization), 400, "invalid-client");
  });

  it.each([STAFF, ADMIN])("지운 대상자의 할 일을 그 대상자 그대로 고쳐도 400 invalid-client(%s) — 지운 대상자에게 저장이다", async (authorization) => {
    await expectRejected(await send("POST", { items: [item({ id: "t-gone", clientId: "gone" })] }, authorization), 400, "invalid-client");
  });

  // 사용자 결정 2026-11-25 — 사회복지사에게 지운(비활성) 담당 대상자는 없는 대상자다. 범위 밖은 지웠든 없든 403(설계 D3-05).
  it.each([
    ["t-gone", 404, "client-not-found"],
    ["t-gone-other", 403, "unassigned-client"],
    ["t-orphan", 403, "unassigned-client"],
  ] as const)("사회복지사는 지운·없는 대상자의 할 일(%s)을 담당 대상자로 옮길 수 없다 — %s %s", async (id, status, code) => {
    await expectRejected(await send("POST", { items: [item({ id })] }), status, code);
  });

  it("같은 팀이지만 담당이 아닌 대상자의 할 일은 만들지도·옮기지도 못한다 — 읽기는 담당 ∪ 팀, 쓰기는 담당만(설계 D3-05)", async () => {
    await expectRejected(await send("POST", { items: [item({ clientId: "same-team" })] }), 403, "unassigned-client");
    await expectRejected(await send("POST", { items: [item({ id: "t-same-team" })] }), 403, "unassigned-client");
  });

  it("관리자는 지운 대상자의 할 일을 다른 대상자로 옮긴다(정리는 관리자 몫)", async () => {
    expect((await send("POST", { items: [item({ id: "t-gone" })] }, ADMIN)).status).toBe(200);
    expect(fakeFirebase.docs.get("todos/t-gone")).toMatchObject({ clientId: "mine", clientName: "김담당", updatedBy: "admin" });
  });

  it.each([STAFF, ADMIN])("활성 표시가 없는 옛 대상자 문서에는 할 일을 달 수 없다(%s) — 400 invalid-client(근무·패턴과 같은 술어 `=== true`, 설계 D3-05)", async (authorization) => {
    fakeFirebase.docs.set("clients/legacy", { name: "오옛날", assigneeIds: ["staff1"] });
    await expectRejected(await send("POST", { items: [item({ clientId: "legacy" })] }, authorization), 400, "invalid-client");
  });

  it("없는 대상자는 관리자도 400 invalid-client", async () => {
    await expectRejected(await send("POST", { items: [item({ clientId: "nobody" })] }, ADMIN), 400, "invalid-client");
  });

  it("없는 할 일을 고치면 404 todo-not-found", async () => {
    await expectRejected(await send("POST", { items: [item({ id: "t-none" })] }), 404, "todo-not-found");
  });

  it("고칠 때 빠진 완료 여부·작성 기록은 기존 값을 지킨다", async () => {
    fakeFirebase.docs.set("todos/t-mine", { ...STORED, clientId: "mine", clientName: "김담당", isDone: true });
    expect((await send("POST", { items: [item({ id: "t-mine", content: "고친 내용" })] })).status).toBe(200);
    expect(fakeFirebase.docs.get("todos/t-mine")).toMatchObject({
      content: "고친 내용", isDone: true, createdBy: "admin", createdAt: STORED.createdAt, updatedBy: "staff1",
    });
    expect(fakeWritesTo("auditLogs/").map((write) => write.data?.action)).toEqual(["todo.update"]);
  });

  it.each([
    ["시작만 있는 시간", item({ startTime: "09:00" }), "invalid-todo-input"],
    ["끝이 시작보다 이르다", item({ startTime: "10:00", endTime: "09:00" }), "invalid-time-range"],
    ["빈 내용", item({ content: "   " }), "invalid-todo-input"],
    ["날짜 형식", item({ date: "2026/11/20" }), "invalid-todo-input"],
    ["대상자 id 형식", item({ clientId: "a/b" }), "invalid-todo-input"],
  ])("%s는 400 %s — 읽기 전에 끊는다", async (_label, body, code) => {
    fakeFirebase.log.length = 0;
    await expectRejected(await send("POST", { items: [body] }), 400, code);
    expect(fakeFirebase.log.filter((entry) => entry.startsWith("tx."))).toEqual([]);
  });

  it.each([[[]], [Array.from({ length: 201 }, () => item())]])("항목이 0건이거나 200건을 넘으면 400 invalid-todo-batch", async (items) => {
    await expectRejected(await send("POST", { items }), 400, "invalid-todo-batch");
  });
});

// 실행 취소의 전제(`domain/schedule/undoPrecondition.ts`) — 되돌릴 할 일을 그 사이 누가 고쳤으면(완료 표시 포함) 409이고 쓰지 않는다.
describe("POST /api/todos — 실행 취소의 전제", () => {
  const written = { date: "2026-11-20", clientId: "mine", content: "상담", isDone: false, visibleToWorkers: false };

  it("내가 쓴 모습 그대로면 되돌린다", async () => {
    const response = await send("POST", { items: [item({ id: "t-mine", content: "되돌린 내용", ifCurrent: todoContentKey(written) })] });
    expect(response.status).toBe(200);
    expect(fakeWritesTo("todos/")[0].data).toMatchObject({ content: "되돌린 내용" });
  });

  it.each([
    ["내용", { content: "다른 사람이 고침" }],
    ["완료 표시", { isDone: true }],
    ["공개 범위", { visibleToWorkers: true }],
  ])("그 사이 누가 %s을(를) 바꿨으면 409 todo-changed-since-edit", async (_label, change) => {
    fakeFirebase.docs.set("todos/t-mine", { ...STORED, clientId: "mine", clientName: "김담당", ...change });
    await expectRejected(
      await send("POST", { items: [item({ id: "t-mine", ifCurrent: todoContentKey(written) })] }), 409, "todo-changed-since-edit",
    );
  });

  it("사회복지사의 범위 밖 할 일은 견주지 않고 범위 판정이 막는다", async () => {
    await expectRejected(
      await send("POST", { items: [item({ id: "t-other", clientId: "other", ifCurrent: "[\"짐작\"]" })] }), 403, "unassigned-client",
    );
  });

  it("관리자는 센터 공통 할 일도 견준다", async () => {
    const center = { ...written, clientId: null, content: "다른 내용" };
    await expectRejected(
      await send("POST", { items: [item({ id: "t-center", clientId: null, ifCurrent: todoContentKey(center) })] }, ADMIN),
      409, "todo-changed-since-edit",
    );
  });

  it.each([
    ["새 할 일에", item({ ifCurrent: "[]" })],
    ["빈 키", item({ id: "t-mine", ifCurrent: "" })],
  ])("전제는 고치는 할 일에만 — %s 보내면 400", async (_label, body) => {
    await expectRejected(await send("POST", { items: [body] }), 400, "invalid-todo-input");
  });
});

describe("DELETE /api/todos", () => {
  it("담당 대상자의 할 일을 지우고 지운 내용을 감사 로그에 남긴다", async () => {
    expect((await send("DELETE", { ids: ["t-mine"] })).status).toBe(200);
    expect(fakeFirebase.docs.has("todos/t-mine")).toBe(false);
    expect(fakeWritesTo("auditLogs/").map((write) => write.data?.action)).toEqual(["todo.delete"]);
  });

  it.each([["t-other"], ["t-center"]])("사회복지사는 %s(담당 밖·센터 공통)를 지울 수 없다 — 함께 보낸 담당 할 일도 남는다", async (id) => {
    await expectRejected(await send("DELETE", { ids: ["t-mine", id] }), 403, "unassigned-client");
    expect(fakeFirebase.docs.has("todos/t-mine")).toBe(true);
  });

  it.each([
    ["t-gone", 404, "client-not-found"],
    ["t-gone-other", 403, "unassigned-client"],
    ["t-orphan", 403, "unassigned-client"],
    ["t-same-team", 403, "unassigned-client"],
  ] as const)("사회복지사는 지운·없는·같은 팀 담당 밖 대상자의 할 일(%s)을 지울 수 없다 — %s %s, 함께 보낸 담당 할 일도 남는다", async (id, status, code) => {
    await expectRejected(await send("DELETE", { ids: ["t-mine", id] }), status, code);
    expect(fakeFirebase.docs.has("todos/t-mine")).toBe(true);
  });

  it("관리자는 지운 대상자의 할 일도 지운다", async () => {
    expect((await send("DELETE", { ids: ["t-gone"] }, ADMIN)).status).toBe(200);
    expect(fakeFirebase.docs.has("todos/t-gone")).toBe(false);
  });

  it("관리자는 센터 공통 할 일도 지운다", async () => {
    expect((await send("DELETE", { ids: ["t-center", "t-other"] }, ADMIN)).status).toBe(200);
    expect(fakeWritesTo("todos/").map((write) => `${write.kind} ${write.path}`)).toEqual(["delete todos/t-center", "delete todos/t-other"]);
  });

  it("없는 할 일이 섞이면 404 todo-not-found이고 아무것도 지우지 않는다", async () => {
    await expectRejected(await send("DELETE", { ids: ["t-mine", "t-none"] }), 404, "todo-not-found");
  });

  it.each([[[]], [["a/b"]], [[7]]])("id 목록 %j는 400 invalid-todo-batch", async (ids) => {
    await expectRejected(await send("DELETE", { ids }), 400, "invalid-todo-batch");
  });
});
