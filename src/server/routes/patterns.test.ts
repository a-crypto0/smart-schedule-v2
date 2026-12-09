// src/server/routes/patterns.test.ts
// 반복 패턴 저장·삭제(A3-008) — 사회복지사는 담당 대상자의 패턴만, 인력은 **그 대상자에 배정된 활성 지원인력**만(겸직은 합집합).
// 대상자·인력 이름은 입력이 아니라 문서에서 싣는다. 요청은 한 트랜잭션이라 한 항목이라도 막히면 아무것도 쓰지 않는다.
// 대상자 판정은 근무 저장과 같은 순서다(설계 D3-05): 사회복지사의 범위(저장할 → 수정 전 대상자, 밖이면 지웠든 없든 403) → 저장할 대상자 활성
// (`=== true`, 아니면 누구나 400 invalid-client) → 수정 전 대상자를 지웠는지(사회복지사 404 client-not-found). 지운 대상자의 패턴은 관리자가
// 옮기고 지운다(A3-028). 역할 행렬은 `editRoutes.access.test.ts`.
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
import { DELETE, POST } from "./patterns";

const ADMIN = "Bearer admin";
const STAFF = "Bearer staff1";

function send(method: "POST" | "DELETE", body: unknown, authorization = STAFF): Promise<Response> {
  const request = new NextRequest("https://example.test/api/patterns", {
    method,
    headers: { Authorization: authorization, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return method === "POST" ? POST(request) : DELETE(request);
}

const pattern = (over: Record<string, unknown> = {}) => ({
  clientId: "mine", dayOfWeek: [3, 1, 3], service: "활동지원", workerId: "w1",
  startTime: "09:00", endTime: "12:00", skipHolidays: false, note: "", isActive: true, ...over,
});

async function expectRejected(response: Response, status: number, code: string) {
  expect({ status: response.status, body: await response.json() }).toEqual({ status, body: { error: code } });
  expect(fakeFirebase.writes).toEqual([]);
}

beforeEach(() => {
  invalidateMaintenanceFlagCache();
  resetFakeFirebase();
  seedFakeUser("admin", ["admin"]);
  seedFakeUser("staff1", ["staff"], { team: "1팀" });
  // w1: 지원인력 · dual: 주거코치+지원인력 · coachOnly: 주거코치만 · off: 사용 중지 지원인력 · stranger: 이 대상자 배정 아님.
  seedFakeUser("w1", ["worker"], { name: "김인력" });
  seedFakeUser("dual", ["coach", "worker"]);
  seedFakeUser("coachOnly", ["coach"]);
  seedFakeUser("off", ["worker"], { isActive: false });
  seedFakeUser("stranger", ["worker"]);
  const assigned = ["staff1", "w1", "dual", "coachOnly", "off"];
  fakeFirebase.docs.set("clients/mine", { name: "김담당", isActive: true, assignedStaffIds: assigned });
  fakeFirebase.docs.set("clients/other", { name: "박남의", isActive: true, assignedStaffIds: ["staff2", "w1"] });
  fakeFirebase.docs.set("clients/gone", { name: "이지움", isActive: false, assignedStaffIds: assigned });
  // gone-other: 지운 담당 밖 · same-team: staff1과 같은 1팀이지만 담당 밖 · legacy: 활성 표시가 없는 옛 문서(staff1 담당).
  fakeFirebase.docs.set("clients/gone-other", { name: "최지움", isActive: false, assignedStaffIds: ["staff2", "w1"] });
  fakeFirebase.docs.set("clients/same-team", { name: "정같팀", team: "1팀", isActive: true, assignedStaffIds: ["staff2", "w1"] });
  fakeFirebase.docs.set("clients/legacy", { name: "오옛날", assignedStaffIds: assigned });
  fakeFirebase.docs.set("patterns/p-mine", { ...pattern(), clientName: "김담당", workerName: "김인력", createdAt: "2026-11-01T00:00:00.000Z" });
  fakeFirebase.docs.set("patterns/p-other", { ...pattern({ clientId: "other" }), clientName: "박남의", workerName: "김인력" });
  for (const [id, clientId] of [["p-gone", "gone"], ["p-gone-other", "gone-other"], ["p-orphan", "nobody"], ["p-same-team", "same-team"]]) {
    fakeFirebase.docs.set(`patterns/${id}`, { ...pattern({ clientId }), clientName: "옛 이름", workerName: "김인력" });
  }
});

describe("POST /api/patterns", () => {
  it("새 패턴 — 요일은 중복 없이 정렬하고, 이름은 문서에서, 옛 skipHolidays만 와도 공휴일 정책으로 바꿔 감사 로그와 함께 쓴다", async () => {
    expect((await send("POST", { items: [pattern({ clientName: "가짜", workerName: "가짜" })] })).status).toBe(200);
    const stored = fakeWritesTo("patterns/")[0].data!;
    expect(stored).toMatchObject({
      clientId: "mine", clientName: "김담당", workerId: "w1", workerName: "김인력",
      dayOfWeek: [1, 3], holidayPolicy: "include",
    });
    // 옛 사본은 새로 쓰지 않는다 — 정본은 holidayPolicy 하나(설계 D1-03).
    expect(stored).not.toHaveProperty("skipHolidays");
    expect(fakeWritesTo("auditLogs/").map((write) => write.data?.action)).toEqual(["pattern.create"]);
  });

  it("공휴일 정책이 정본이다 — 옛 skipHolidays와 함께 와도 정책만 쓴다", async () => {
    await send("POST", { items: [pattern({ holidayPolicy: "exclude" })] });
    const stored = fakeWritesTo("patterns/")[0].data!;
    expect(stored).toMatchObject({ holidayPolicy: "exclude" });
    expect(stored).not.toHaveProperty("skipHolidays");
  });

  it("정책만 보내도 된다(지금 화면) — 둘 다 없거나 skipHolidays가 boolean이 아니면 400", async () => {
    const { skipHolidays: _omit, ...neither } = pattern();
    await expectRejected(await send("POST", { items: [neither] }), 400, "invalid-pattern-input");
    await expectRejected(await send("POST", { items: [pattern({ skipHolidays: "yes", holidayPolicy: "include" })] }), 400, "invalid-pattern-input");
    const { skipHolidays: _omit2, ...policyOnly } = pattern({ holidayPolicy: "only" });
    expect((await send("POST", { items: [policyOnly] })).status).toBe(200);
    expect(fakeWritesTo("patterns/")[0].data).toMatchObject({ holidayPolicy: "only" });
  });

  it("자정을 넘는 근무는 표시가 있어야 한다", async () => {
    await expectRejected(await send("POST", { items: [pattern({ startTime: "22:00", endTime: "06:00" })] }), 400, "invalid-time-range");
    expect((await send("POST", { items: [pattern({ startTime: "22:00", endTime: "06:00", isOvernightEnd: true })] })).status).toBe(200);
    expect(fakeWritesTo("patterns/")[0].data).toMatchObject({ isOvernightEnd: true });
  });

  it("주거코치+지원인력 겸직도 지원인력으로 배정된다(역할 합집합)", async () => {
    expect((await send("POST", { items: [pattern({ workerId: "dual" })] })).status).toBe(200);
  });

  it.each([
    ["주거코치만인 계정", "coachOnly"],
    ["사용 중지된 지원인력", "off"],
    ["그 대상자에 배정되지 않은 지원인력", "stranger"],
    ["없는 계정", "nobody"],
  ])("%s은 400 invalid-worker", async (_label, workerId) => {
    await expectRejected(await send("POST", { items: [pattern({ workerId })] }), 400, "invalid-worker");
  });

  it("사회복지사는 담당이 아닌 대상자의 패턴을 만들 수 없다 — 403 unassigned-client", async () => {
    await expectRejected(await send("POST", { items: [pattern({ clientId: "other" })] }), 403, "unassigned-client");
  });

  it("남의 담당 패턴을 내 대상자로 옮겨 가져올 수 없다(수정 전 대상자도 본다)", async () => {
    await expectRejected(await send("POST", { items: [pattern({ id: "p-other" })] }), 403, "unassigned-client");
  });

  it("관리자는 담당과 무관하게 저장하고, 고치면 만든 시각을 지킨다", async () => {
    expect((await send("POST", { items: [pattern({ id: "p-mine", note: "고침" })] }, ADMIN)).status).toBe(200);
    expect(fakeFirebase.docs.get("patterns/p-mine")).toMatchObject({ note: "고침", createdAt: "2026-11-01T00:00:00.000Z" });
    expect(fakeWritesTo("auditLogs/").map((write) => write.data?.action)).toEqual(["pattern.update"]);
  });

  it("같은 팀이지만 담당이 아닌 대상자의 패턴은 만들지도·옮기지도 못한다 — 읽기는 담당 ∪ 팀, 쓰기는 담당만(설계 D3-05)", async () => {
    await expectRejected(await send("POST", { items: [pattern({ clientId: "same-team" })] }), 403, "unassigned-client");
    await expectRejected(await send("POST", { items: [pattern({ id: "p-same-team" })] }), 403, "unassigned-client");
  });

  it.each([ADMIN, STAFF])("지운 대상자·활성 표시가 없는 옛 문서에 새 패턴을 만들 수 없다(%s) — 400 invalid-client(근무와 같은 술어 `=== true`)", async (authorization) => {
    await expectRejected(await send("POST", { items: [pattern({ clientId: "gone" })] }, authorization), 400, "invalid-client");
    await expectRejected(await send("POST", { items: [pattern({ clientId: "legacy" })] }, authorization), 400, "invalid-client");
  });

  it("사회복지사가 담당 대상자를 고르면 인력 배정보다 범위가 먼저다 — 범위 밖이면 인력이 틀려도 403", async () => {
    await expectRejected(await send("POST", { items: [pattern({ clientId: "other", workerId: "stranger" })] }), 403, "unassigned-client");
    await expectRejected(await send("POST", { items: [pattern({ clientId: "gone-other" })] }), 403, "unassigned-client");
    await expectRejected(await send("POST", { items: [pattern({ clientId: "nobody" })] }), 403, "unassigned-client");
  });

  // 사용자 결정 2026-11-25 — 사회복지사에게 지운 담당 대상자는 없는 대상자다. 범위 밖은 지웠든 없든 403(설계 D3-05).
  it.each([
    ["p-gone", 404, "client-not-found"],
    ["p-gone-other", 403, "unassigned-client"],
    ["p-orphan", 403, "unassigned-client"],
  ] as const)("사회복지사는 지운·없는 대상자의 패턴(%s)을 담당 대상자로 옮길 수 없다 — %s %s", async (id, status, code) => {
    await expectRejected(await send("POST", { items: [pattern({ id })] }), status, code);
  });

  it.each([ADMIN, STAFF])("지운 대상자의 패턴을 그 대상자 그대로 고치면 400 invalid-client(%s) — 지운 대상자에게 저장이다", async (authorization) => {
    await expectRejected(await send("POST", { items: [pattern({ id: "p-gone", clientId: "gone" })] }, authorization), 400, "invalid-client");
  });

  it("관리자는 지운·없는 대상자의 패턴을 활성 대상자로 옮긴다(정리는 관리자 몫, A3-028)", async () => {
    expect((await send("POST", { items: [pattern({ id: "p-gone" }), pattern({ id: "p-orphan" })] }, ADMIN)).status).toBe(200);
    expect(fakeFirebase.docs.get("patterns/p-gone")).toMatchObject({ clientId: "mine", clientName: "김담당" });
    expect(fakeFirebase.docs.get("patterns/p-orphan")).toMatchObject({ clientId: "mine", clientName: "김담당" });
  });

  it("없는 패턴을 고치면 404 pattern-not-found", async () => {
    await expectRejected(await send("POST", { items: [pattern({ id: "p-none" })] }), 404, "pattern-not-found");
  });

  it("한 항목이라도 막히면 같은 요청의 다른 항목도 쓰지 않는다", async () => {
    await expectRejected(await send("POST", { items: [pattern(), pattern({ workerId: "stranger" })] }), 400, "invalid-worker");
  });

  it.each([
    ["빈 요일", { dayOfWeek: [] }],
    ["요일 범위 밖", { dayOfWeek: [7] }],
    ["정수 아닌 요일", { dayOfWeek: [1.5] }],
    ["모르는 서비스", { service: "청소" }],
    ["공휴일 정책 값", { holidayPolicy: "sometimes" }],
    ["인력 id 형식", { workerId: "a/b" }],
    ["활성 여부 누락", { isActive: undefined }],
  ])("%s는 400 invalid-pattern-input — 읽기 전에 끊는다", async (_label, over) => {
    fakeFirebase.log.length = 0;
    await expectRejected(await send("POST", { items: [pattern(over)] }), 400, "invalid-pattern-input");
    expect(fakeFirebase.log.filter((entry) => entry.startsWith("tx."))).toEqual([]);
  });

  it.each([[[]], [Array.from({ length: 201 }, () => pattern())]])("항목이 0건이거나 200건을 넘으면 400 invalid-pattern-batch", async (items) => {
    await expectRejected(await send("POST", { items }), 400, "invalid-pattern-batch");
  });
});

describe("DELETE /api/patterns", () => {
  it("담당 대상자의 패턴을 지우고 감사 로그를 남긴다", async () => {
    expect((await send("DELETE", { ids: ["p-mine"] })).status).toBe(200);
    expect(fakeFirebase.docs.has("patterns/p-mine")).toBe(false);
    expect(fakeWritesTo("auditLogs/").map((write) => write.data?.action)).toEqual(["pattern.delete"]);
  });

  it("사회복지사는 담당 밖 패턴을 지울 수 없다 — 함께 보낸 담당 패턴도 남는다", async () => {
    await expectRejected(await send("DELETE", { ids: ["p-mine", "p-other"] }), 403, "unassigned-client");
  });

  it("관리자는 담당과 무관하게 지운다", async () => {
    expect((await send("DELETE", { ids: ["p-other"] }, ADMIN)).status).toBe(200);
    expect(fakeFirebase.docs.has("patterns/p-other")).toBe(false);
  });

  it.each([
    ["p-gone", 404, "client-not-found"],
    ["p-gone-other", 403, "unassigned-client"],
    ["p-orphan", 403, "unassigned-client"],
    ["p-same-team", 403, "unassigned-client"],
  ] as const)("사회복지사는 지운·없는·같은 팀 담당 밖 대상자의 패턴(%s)을 지울 수 없다 — %s %s, 함께 보낸 담당 패턴도 남는다", async (id, status, code) => {
    await expectRejected(await send("DELETE", { ids: ["p-mine", id] }), status, code);
  });

  it("관리자는 지운·없는 대상자의 패턴도 지운다(대상자를 지워도 패턴은 남는다 — 정리, A3-028)", async () => {
    expect((await send("DELETE", { ids: ["p-gone", "p-gone-other", "p-orphan"] }, ADMIN)).status).toBe(200);
    expect(["p-gone", "p-gone-other", "p-orphan"].map((id) => fakeFirebase.docs.has(`patterns/${id}`))).toEqual([false, false, false]);
    expect(fakeWritesTo("auditLogs/").map((write) => write.data?.action)).toEqual(["pattern.delete", "pattern.delete", "pattern.delete"]);
  });

  it("없는 패턴이 섞이면 404 pattern-not-found이고 아무것도 지우지 않는다", async () => {
    await expectRejected(await send("DELETE", { ids: ["p-mine", "p-none"] }), 404, "pattern-not-found");
  });

  it.each([[[]], [["a/b"]]])("id 목록 %j는 400 invalid-pattern-batch", async (ids) => {
    await expectRejected(await send("DELETE", { ids }), 400, "invalid-pattern-batch");
  });
});
