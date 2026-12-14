// src/server/routes/accountRoutes.access.test.ts
// **계정·시스템 라우트의 인가 행렬**(A3-008 · A3-005) — `/api/admin/*`(계정·초기화)·본인 비밀번호 변경·파생 요약 자가 치유·AI 설정 조회.
// 인증 경계·레이트리밋·디렉터리 갱신·감사 빌더는 **진짜**이고 Admin SDK만 메모리 대역이다(`server/firebase/fakeFirebaseAdmin.ts`).
// 편집 라우트는 `editRoutes.access.test.ts`·`mutationRoutes.access.test.ts`, 조회 라우트는 `readRoutes.access.test.ts`.
//  - 허용: 200이고 무언가를 읽거나 쓴다. 거부: 라우트의 코드(403)이고 **아무것도 읽거나 쓰지 않는다**(인증 경계가 읽는 본인 사용자
//    문서·점검 플래그 밖의 읽기·쓰기·Auth 호출 0).
//  - 계정 라우트(`/api/admin/*`·비밀번호 변경)는 **토큰 폐기를 Auth 백엔드에 확인**한다 — Auth에서 사용 중지된 계정은 403
//    `active-user-required`. 초기화(진행 상태 조회 포함)만 점검 중에 통하고, 임시 비밀번호 계정은 비밀번호 변경만 통한다.
//  - 사회복지사가 다루는 계정의 판정(`canStaffManageWorkerAccount` — 겸직 계정 제외, A3-001 · `staffLinkedToWorker` — 활성 대상자 공유,
//    설계 D3-05)은 reset-password·users/[uid] 라우트 테스트가 본다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { UserRole } from "@/types";

vi.mock("firebase-admin/app", async () => (await import("@/server/firebase/fakeFirebaseAdmin")).fakeAppModule);
vi.mock("firebase-admin/auth", async () => (await import("@/server/firebase/fakeFirebaseAdmin")).fakeAuthModule);
vi.mock("@/server/firebase/firestore", async (importOriginal) => ({
  ...await importOriginal<object>(),
  getFirestore: (await import("@/server/firebase/fakeFirebaseAdmin")).fakeGetFirestore,
}));

import { fakeFirebase, resetFakeFirebase, seedFakeUser } from "@/server/firebase/fakeFirebaseAdmin";
import { invalidateMaintenanceFlagCache } from "@/server/firebase/admin";
import { GET as accountsGet, POST as accountsPost } from "./admin/accounts";
import { GET as dataResetGet, POST as dataResetPost } from "./admin/data-reset";
import { POST as resetPassword } from "./admin/reset-password";
import { POST as scheduleRecalc } from "./admin/schedule-recalc";
import { POST as retentionCleanup } from "./admin/retention";
import { PATCH as userPatch } from "./admin/users/[uid]";
import { PATCH as userActive } from "./admin/users/[uid]/active";
import { POST as userApproval } from "./admin/users/[uid]/approval";
import { POST as changePassword } from "./account/password";
import { POST as rebuildDirectories } from "./directories/rebuild";
import { GET as parseAvailabilityConfig, POST as parseAvailability } from "./ai/parse-availability";
import { GET as parseRosterConfig, POST as parseRoster } from "./ai/parse-roster";

/** 행위자 — uid가 곧 이름이다(`Bearer <uid>`). 겸직은 합집합이고 역할 순서(`roles[0]` = 대표 역할)와 무관해야 한다. */
const ACTORS = {
  admin: ["admin"],
  staff: ["staff"],
  coach: ["coach"],
  worker: ["worker"],
  "admin+worker": ["admin", "worker"],
  "staff+admin": ["staff", "admin"],
  "staff+worker": ["staff", "worker"],
  "coach+worker": ["coach", "worker"],
  "staff+coach": ["staff", "coach"],
  "worker+staff": ["worker", "staff"],
  "coach+admin": ["coach", "admin"],
} as const satisfies Record<string, readonly UserRole[]>;
type Actor = keyof typeof ACTORS;
const ALL_ACTORS = Object.keys(ACTORS) as Actor[];
const ADMINS: Actor[] = ["admin", "admin+worker", "staff+admin", "coach+admin"];
const EDITORS: Actor[] = [...ADMINS, "staff", "staff+worker", "staff+coach", "worker+staff"];

type Call = (authorization: string | null) => Promise<Response>;
/** 동적 세그먼트(`[id]`·`[uid]`)를 받는 핸들러도 함께 — 라우트가 쓰는 키만 채워 넘긴다. */
type RouteParams = { id: string; uid: string };
type Handler = (request: NextRequest, context: { params: Promise<RouteParams> }) => Promise<Response>;

function send(handler: Handler, method: string, path: string, body?: unknown, params: Partial<RouteParams> = {}): Call {
  return (authorization) => handler(new NextRequest(`https://example.test${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(authorization ? { Authorization: authorization } : {}) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  }), { params: Promise.resolve(params as RouteParams) });
}

/** 편집자가 아니면 `editor-required`, 편집자인데 관리자가 아니면 `admin-required` — 관리자 전용 필드를 편집자 경계 뒤에서 막는 라우트. */
const adminOnlyBehindEditor = (actor: Actor) => (EDITORS.includes(actor) ? "admin-required" : "editor-required");

interface RouteCase {
  name: string;
  call: Call;
  allowed: readonly Actor[];
  deniedWith: string | ((actor: Actor) => string);
  /** 토큰 폐기를 Auth 백엔드에 확인한다(민감 경로). */
  checksRevoked?: boolean;
  /** 점검 중에도 통한다(초기화 자신과 진행 상태). */
  allowsMaintenance?: boolean;
  /** 임시 비밀번호 계정도 통한다(비밀번호 변경). */
  allowsMustChangePassword?: boolean;
  /** 허용일 때의 응답 판정 — 없으면 200이고 무언가를 읽거나 썼다. */
  expectAllowed?: (response: Response) => Promise<void>;
  /** 점검 중(다른 초기화가 진행 중)일 때의 판정 — 없으면 `expectAllowed`와 같다. */
  expectDuringMaintenance?: (response: Response) => Promise<void>;
}

/** AI 키가 없으면(GEMINI_API_KEY 미설정) 설정 조회는 "꺼짐"만 알리고 해석은 할당량·외부 호출 없이 거부한다 — 화면은 입력창을 숨긴다. */
const configuredFalse = async (response: Response) => {
  expect({ status: response.status, body: await response.json() }).toEqual({ status: 200, body: { configured: false } });
  expect(routeTouches()).toEqual([]);
};
const notConfigured = async (response: Response) => {
  expect(await response.json()).toEqual({ error: "ai-not-configured" });
  expect(routeTouches()).toEqual([]);
};

const NEW_ACCOUNT = { loginId: "new01", password: "secret12", name: "새 인력", roles: ["worker"] };
const PARSE_INPUT = { text: "15일 병원", year: 2026, month: 11, candidates: [{ id: "w1", name: "인력" }] };
const ROSTER_INPUT = { text: "김민수 님 수요일 돌봄코치 1시간 늘려줘", year: 2026, month: 11, clients: [{ id: "c1", name: "김민수" }], workers: [] };

const ROUTES: RouteCase[] = [
  { name: "GET /api/admin/accounts", call: send(accountsGet, "GET", "/api/admin/accounts"),
    allowed: ADMINS, deniedWith: "admin-required", checksRevoked: true },
  { name: "POST /api/admin/accounts", call: send(accountsPost, "POST", "/api/admin/accounts", NEW_ACCOUNT),
    allowed: ADMINS, deniedWith: "admin-required", checksRevoked: true },
  { name: "GET /api/admin/data-reset", call: send(dataResetGet, "GET", "/api/admin/data-reset"),
    allowed: ADMINS, deniedWith: "admin-required", checksRevoked: true, allowsMaintenance: true,
    expectAllowed: async (response) => { expect(response.status).toBe(200); expect(await response.json()).toHaveProperty("state"); } },
  // 점검 경계는 통과하고, 진행 중인 다른 초기화가 있으면 경로가 409로 막는다(동시 시작 — A3-017).
  { name: "POST /api/admin/data-reset", call: send(dataResetPost, "POST", "/api/admin/data-reset", { confirmText: "초기화" }),
    allowed: ADMINS, deniedWith: "admin-required", checksRevoked: true, allowsMaintenance: true,
    expectDuringMaintenance: async (response) => {
      expect({ status: response.status, body: await response.json() }).toEqual({ status: 409, body: { error: "data-reset-in-progress" } });
    } },
  { name: "POST /api/admin/schedule-recalc (미리 보기)",
    call: send(scheduleRecalc, "POST", "/api/admin/schedule-recalc", { from: "2026-12-01", to: "2026-12-31", services: ["돌봄코치"] }),
    allowed: ADMINS, deniedWith: "admin-required", checksRevoked: true },
  { name: "POST /api/admin/retention (미리 보기)", call: send(retentionCleanup, "POST", "/api/admin/retention", {}),
    allowed: ADMINS, deniedWith: "admin-required", checksRevoked: true },
  // 사회복지사(겸직 포함)는 담당을 공유하는 순수 지원인력만 — 여기 w1은 모든 행위자와 c1을 공유한다.
  { name: "POST /api/admin/reset-password", call: send(resetPassword, "POST", "/api/admin/reset-password", { uid: "w1" }),
    allowed: EDITORS, deniedWith: "editor-required", checksRevoked: true },
  { name: "PATCH /api/admin/users/[uid] (소속·메모)", call: send(userPatch, "PATCH", "/api/admin/users/w1", { memo: "수요일 17시까지" }, { uid: "w1" }),
    allowed: EDITORS, deniedWith: "editor-required", checksRevoked: true },
  { name: "PATCH /api/admin/users/[uid] (이름)", call: send(userPatch, "PATCH", "/api/admin/users/w1", { name: "새 이름" }, { uid: "w1" }),
    allowed: ADMINS, deniedWith: adminOnlyBehindEditor, checksRevoked: true },
  { name: "PATCH /api/admin/users/[uid]/active", call: send(userActive, "PATCH", "/api/admin/users/w1/active", { isActive: false }, { uid: "w1" }),
    allowed: ADMINS, deniedWith: "admin-required", checksRevoked: true },
  { name: "POST /api/admin/users/[uid]/approval", call: send(userApproval, "POST", "/api/admin/users/p1/approval", { action: "approve" }, { uid: "p1" }),
    allowed: ADMINS, deniedWith: "admin-required", checksRevoked: true },
  // 본인 비밀번호 — 활성 계정이면 누구나(역할 무관), 임시 비밀번호 계정이 바꾸러 오는 유일한 경로.
  { name: "POST /api/account/password", call: send(changePassword, "POST", "/api/account/password", { newPassword: "새비밀번호123" }),
    allowed: ALL_ACTORS, deniedWith: "-", checksRevoked: true, allowsMustChangePassword: true },
  { name: "POST /api/directories/rebuild", call: send(rebuildDirectories, "POST", "/api/directories/rebuild"),
    allowed: ALL_ACTORS, deniedWith: "-" },
  { name: "GET /api/ai/parse-availability", call: send(parseAvailabilityConfig, "GET", "/api/ai/parse-availability"),
    allowed: EDITORS, deniedWith: "editor-required", expectAllowed: configuredFalse },
  { name: "POST /api/ai/parse-availability", call: send(parseAvailability, "POST", "/api/ai/parse-availability", PARSE_INPUT),
    allowed: EDITORS, deniedWith: "editor-required", expectAllowed: notConfigured },
  { name: "GET /api/ai/parse-roster", call: send(parseRosterConfig, "GET", "/api/ai/parse-roster"),
    allowed: EDITORS, deniedWith: "editor-required", expectAllowed: configuredFalse },
  // 행렬 빈칸(설계 D3-05) — 근무표 조정 해석도 편집자만, 키가 없으면 호출 한도·외부 호출 없이 거부한다.
  { name: "POST /api/ai/parse-roster", call: send(parseRoster, "POST", "/api/ai/parse-roster", ROSTER_INPUT),
    allowed: EDITORS, deniedWith: "editor-required", expectAllowed: notConfigured },
];

let actorUid = "";

/** 인증 경계 밖에서 라우트가 건드린 것 — 본인 사용자 문서·점검 플래그 읽기는 경계의 몫이라 뺀다. */
function routeTouches(): string[] {
  return [
    ...fakeFirebase.log.filter((entry) => entry !== `get users/${actorUid}` && entry !== "get systemOperations/data-reset"),
    ...fakeFirebase.authCalls,
  ];
}

function seedActor(actor: Actor, over: Record<string, unknown> = {}): string {
  actorUid = actor;
  return seedFakeUser(actor, ACTORS[actor], over);
}

async function expectAllowed(route: RouteCase, response: Response) {
  if (route.expectAllowed) return route.expectAllowed(response);
  expect(response.status).toBe(200);
  expect(routeTouches().length).toBeGreaterThan(0);
}

beforeEach(() => {
  invalidateMaintenanceFlagCache();
  resetFakeFirebase();
  vi.stubEnv("GEMINI_API_KEY", "");
  vi.spyOn(console, "error").mockImplementation(() => {});
  // 허용 경로가 끝까지 도는 최소 세계 — 순수 지원인력 w1(모든 행위자와 담당 c1을 공유), 승인 대기 신청자 p1.
  seedFakeUser("w1", ["worker"]);
  seedFakeUser("p1", ["worker"], { isActive: false, approvalStatus: "pending" });
  fakeFirebase.authUsers.set("p1", { uid: "p1", email: "p1@center.local", disabled: true });
  fakeFirebase.docs.set("clients/c1", { name: "김민수", isActive: true, team: "1팀", assignedStaffIds: [...ALL_ACTORS, "w1"] });
  fakeFirebase.log.length = 0;
});

afterEach(() => vi.unstubAllEnvs());

describe.each(ROUTES)("$name", (route) => {
  it.each(ALL_ACTORS)("%s", async (actor) => {
    const response = await route.call(seedActor(actor));
    if (route.allowed.includes(actor)) return expectAllowed(route, response);
    const code = typeof route.deniedWith === "function" ? route.deniedWith(actor) : route.deniedWith;
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 403, body: { error: code } });
    expect(routeTouches()).toEqual([]);
  });

  it.each([
    ["토큰 없음", null, {}, false, 401, "missing-token"],
    ["폐기·위조된 토큰", "Bearer revoked", {}, false, 401, "invalid-token"],
    ["사용 중지 계정", undefined, { isActive: false }, false, 403, "active-user-required"],
    ["역할 없는 문서", undefined, { roles: [], role: "unknown" }, false, 403, "active-user-required"],
    ["임시 비밀번호", undefined, { mustChangePassword: true }, false, 403, "must-change-password"],
    ["점검 중", undefined, {}, true, 503, "maintenance-mode"],
  ] as const)("허용 역할이 %s이면", async (label, header, userOver, maintenance, status, code) => {
    const authorization = seedActor(route.allowed[0], userOver);
    if (maintenance) fakeFirebase.docs.set("systemOperations/data-reset", { status: "running", updatedAt: new Date().toISOString() });
    const response = await route.call(header === undefined ? authorization : header);
    if (maintenance && route.allowsMaintenance && route.expectDuringMaintenance) return route.expectDuringMaintenance(response);
    if ((maintenance && route.allowsMaintenance) || (label === "임시 비밀번호" && route.allowsMustChangePassword)) {
      return expectAllowed(route, response);
    }
    expect({ status: response.status, body: await response.json() }).toEqual({ status, body: { error: code } });
    expect(routeTouches()).toEqual([]);
  });

  it(`토큰 폐기 확인은 ${route.checksRevoked ? "한다(민감 경로)" : "하지 않는다(요청마다 Auth 호출을 늘리지 않는다)"}`, async () => {
    await expectAllowed(route, await route.call(seedActor(route.allowed[0])));
    expect(fakeFirebase.checkRevoked).toEqual([route.checksRevoked === true]);
  });

  if (route.checksRevoked) {
    it("Auth에서 사용 중지된 계정은 폐기 확인이 알아채 403 active-user-required — 아무것도 건드리지 않는다", async () => {
      // 사용자 문서는 활성·허용 역할이고 Auth만 사용 중지 — 문서가 없으면 폐기 확인 없이도 문서 검사가 같은 403을 내 시험이 되지 않는다.
      actorUid = "disabled";
      seedFakeUser("disabled", ACTORS[route.allowed[0]]);
      fakeFirebase.authUsers.set("disabled", { uid: "disabled", email: "disabled@center.local", disabled: true });
      const response = await route.call("Bearer disabled");
      expect({ status: response.status, body: await response.json() }).toEqual({ status: 403, body: { error: "active-user-required" } });
      expect(routeTouches()).toEqual([]);
    });
  }
});
