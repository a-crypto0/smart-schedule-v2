// src/server/routes/setup.test.ts
// 최초 관리자 만들기(A3-008 · A3-005) — 무인증 경로라 배포 비밀값(`SETUP_BOOTSTRAP_SECRET`)이 맞을 때만, 사용자가 한 명도 없을 때만
// 동작한다. 동시 요청은 부트스트랩 잠금(`settings/bootstrap`, 10분 지나면 낡은 잠금)으로 하나만 통과하고, 도중에 실패하면 만든 Auth
// 계정·문서·잠금을 지워 다시 시도할 수 있게 한다. 비밀값 불일치가 GET 404·POST 403으로 갈리는 것은 대장 A3-057(정보성)이다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("firebase-admin/app", async () => (await import("@/server/firebase/fakeFirebaseAdmin")).fakeAppModule);
vi.mock("firebase-admin/auth", async () => (await import("@/server/firebase/fakeFirebaseAdmin")).fakeAuthModule);
vi.mock("@/server/firebase/firestore", async (importOriginal) => ({
  ...await importOriginal<object>(),
  getFirestore: (await import("@/server/firebase/fakeFirebaseAdmin")).fakeGetFirestore,
}));

import { fakeFirebase, fakeWritesTo, resetFakeFirebase, seedFakeUser } from "@/server/firebase/fakeFirebaseAdmin";
import { GET, POST } from "./setup";

const SECRET = "bootstrap-secret-0123";
const ADMIN_INPUT = { loginId: "boss", password: "secret12", name: "센터장" };

function request(method: "GET" | "POST", secret: string | null, body: unknown = ADMIN_INPUT): NextRequest {
  return new NextRequest("https://example.test/api/setup", {
    method,
    headers: { "Content-Type": "application/json", ...(secret !== null && { "x-setup-secret": secret }) },
    ...(method === "POST" && { body: JSON.stringify(body) }),
  });
}

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

/** 아무것도 만들거나 지우지 않았다 — Auth 계정·사용자 문서·잠금 모두. */
function expectNothingCreated() {
  expect(fakeFirebase.authCalls.filter((call) => !call.startsWith("getUser"))).toEqual([]);
  expect(fakeFirebase.writes).toEqual([]);
}

beforeEach(() => {
  resetFakeFirebase();
  vi.stubEnv("SETUP_BOOTSTRAP_SECRET", SECRET);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.unstubAllEnvs());

describe("비밀값", () => {
  it("배포에 비밀값이 없으면 GET 404·POST 503 — 아무것도 읽지 않는다", async () => {
    vi.stubEnv("SETUP_BOOTSTRAP_SECRET", "");
    expect((await GET(request("GET", SECRET))).status).toBe(404);
    expect((await POST(request("POST", SECRET))).status).toBe(503);
    expect(fakeFirebase.log).toEqual([]);
    expectNothingCreated();
  });

  it.each([["다른 값", "bootstrap-secret-9999"], ["길이가 다른 값", "short"], ["빈 헤더", ""], ["헤더 없음", null]])(
    "%s이면 GET 404·POST 403 — 사용자 유무도 읽지 않는다", async (_label, secret) => {
      expect((await GET(request("GET", secret))).status).toBe(404);
      expect((await POST(request("POST", secret))).status).toBe(403);
      expect(fakeFirebase.log).toEqual([]);
      expectNothingCreated();
    },
  );

  it("맞으면 GET이 사용자 유무만 알려 준다", async () => {
    expect(await (await GET(request("GET", SECRET))).json()).toEqual({ hasUsers: false });
    seedFakeUser("someone", ["worker"]);
    expect(await (await GET(request("GET", SECRET))).json()).toEqual({ hasUsers: true });
  });
});

describe("POST /api/setup", () => {
  it("사용자가 없으면 관리자 하나를 만든다 — 역할 admin만, 임시 비밀번호 아님, 감사 로그, 잠금은 완료로", async () => {
    expect((await POST(request("POST", SECRET))).status).toBe(200);
    const [authUser] = [...fakeFirebase.authUsers.values()];
    expect(authUser).toMatchObject({ email: "boss@center.local", displayName: "센터장", disabled: false });
    expect(fakeFirebase.docs.get(`users/${authUser.uid}`)).toEqual({
      uid: authUser.uid, loginId: "boss", name: "센터장", role: "admin", roles: ["admin"], email: "boss@center.local", isActive: true, createdAt: expect.any(String),
    });
    expect(fakeWritesTo("auditLogs/")[0].data).toMatchObject({ action: "admin.account.create", resourceId: authUser.uid });
    expect(fakeFirebase.docs.get("settings/bootstrap")).toMatchObject({ status: "completed", adminUid: authUser.uid });
  });

  it("사용자가 이미 있으면 409 — Auth 계정도 잠금도 만들지 않는다", async () => {
    seedFakeUser("someone", ["worker"]);
    fakeFirebase.writes.length = 0;
    expect((await POST(request("POST", SECRET))).status).toBe(409);
    expectNothingCreated();
  });

  it.each([
    ["다른 요청이 만드는 중(잠금 10분 안)", { status: "creating", createdAt: minutesAgo(1) }],
    ["이미 끝난 설정", { status: "completed", adminUid: "gone" }],
  ])("%s이면 409 — 계정을 만들지 않고 잠금도 건드리지 않는다", async (_label, bootstrap) => {
    fakeFirebase.docs.set("settings/bootstrap", bootstrap);
    expect((await POST(request("POST", SECRET))).status).toBe(409);
    expectNothingCreated();
    expect(fakeFirebase.docs.get("settings/bootstrap")).toEqual(bootstrap);
  });

  it("10분 넘게 남은 '만드는 중' 잠금은 낡은 것으로 보고 이어서 만든다", async () => {
    fakeFirebase.docs.set("settings/bootstrap", { status: "creating", createdAt: minutesAgo(11) });
    expect((await POST(request("POST", SECRET))).status).toBe(200);
    expect(fakeFirebase.docs.get("settings/bootstrap")).toMatchObject({ status: "completed" });
  });

  it.each([
    [{ ...ADMIN_INPUT, loginId: "a b" }, "invalid-login-id"],
    [{ ...ADMIN_INPUT, password: "12345" }, "invalid-password"],
    [{ ...ADMIN_INPUT, name: "  " }, "invalid-name"],
  ])("입력이 틀리면 400 — 사용자 유무를 읽기 전에(%j → %s)", async (body, code) => {
    const response = await POST(request("POST", SECRET, body));
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: { error: code } });
    expect(fakeFirebase.log).toEqual([]);
    expectNothingCreated();
  });

  it("Auth 계정 만들기가 실패하면 잠금을 지워 다시 시도할 수 있게 한다 — 원문 없이 500", async () => {
    fakeFirebase.authFailures.push({ method: "createUser", error: new Error("Internal backend error: project-x") });
    const response = await POST(request("POST", SECRET));
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain("project-x");
    expect(fakeFirebase.docs.has("settings/bootstrap")).toBe(false);
    expect(await (await GET(request("GET", SECRET))).json()).toEqual({ hasUsers: false });
  });

  it("문서 커밋이 실패하면 만든 Auth 계정·문서·잠금을 모두 지운다", async () => {
    fakeFirebase.commitFailures.push({ match: (writes) => writes.some((write) => write.path.startsWith("users/")), error: new Error("13 INTERNAL") });
    expect((await POST(request("POST", SECRET))).status).toBe(500);
    expect(fakeFirebase.authUsers.size).toBe(0);
    expect([...fakeFirebase.docs.keys()]).toEqual([]);
  });
});
