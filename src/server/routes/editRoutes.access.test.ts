// src/server/routes/editRoutes.access.test.ts
// 나머지 **편집 라우트의 인가 행렬**(A3-008) — 할 일·패턴(편집자)과 관리 화면의 공휴일·주거코치 설정·월 시급·단가·근태·팀(관리자).
// 주거코치 근무·대상자·시나리오·근무 불가는 `mutationRoutes.access.test.ts`, 조회 라우트는 `readRoutes.access.test.ts`가 같은 방식으로 본다.
// 인증 경계·레이트리밋·감사 빌더는 **진짜**이고 Admin SDK만 메모리 대역이다(`server/firebase/fakeFirebaseAdmin.ts`).
//  - 허용: 200이고 무언가를 읽거나 쓴다. 거부: 라우트의 코드(403)이고 **아무것도 읽거나 쓰지 않는다**(인증 경계가 읽는 본인 사용자
//    문서·점검 플래그 밖의 읽기·쓰기·Auth 호출·외부 fetch 0).
//  - 인증 상태(토큰 없음·폐기·사용 중지·역할 없음·임시 비밀번호·점검 중)는 허용 역할로 보내도 같은 코드로 막히고 아무것도 건드리지 않는다.
//  - 토큰 폐기 확인(`checkRevoked`)은 민감 경로(`/api/admin/*`·비밀번호)만 — 여기 라우트는 요청마다 Auth 호출을 늘리지 않는다.
// 계약은 CLAUDE.md "서버 API 경계" 표: 할 일·패턴은 편집자(담당 판정은 각 라우트 테스트 — 지운 대상자의 할 일은 관리자만, 맨 아래 표),
// 공휴일·단가·월 시급·근태·주거코치 설정·팀은 admin.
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
import { DELETE as todosDelete, POST as todosPost } from "./todos";
import { PATCH as todoDone } from "./todos/[id]/done";
import { DELETE as patternsDelete, POST as patternsPost } from "./patterns";
import { PATCH as patternActive } from "./patterns/[id]/active";
import { DELETE as holidaysDelete, GET as holidaysGet, POST as holidaysPost, PUT as holidaysPut } from "./holidays";
import { GET as holidayApiKeyGet } from "./holidays/api-key";
import { PUT as houseCoachConfigPut } from "./house-coach-config";
import { POST as monthlyRatesPost } from "./monthly-rates";
import { DELETE as unitPricesDelete, POST as unitPricesPost } from "./unit-prices";
import { DELETE as attendanceDelete, POST as attendancePost, PUT as attendancePut } from "./staff-attendance";
import { PUT as teamConfigPut } from "./team-config";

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
  // 편집 역할이 뒤에 있는 겸직 — 저장된 첫 역할(`roles[0]`)만 보는 경계면 여기서 막힌다.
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

interface RouteCase {
  name: string;
  call: Call;
  /** 200을 받는 역할 — 나머지는 `deniedWith`로 403. */
  allowed: readonly Actor[];
  deniedWith: string;
}

const PATTERN = {
  clientId: "c1", dayOfWeek: [1, 3], service: "활동지원", workerId: "w1",
  startTime: "09:00", endTime: "12:00", skipHolidays: false, note: "", isActive: true,
};
const UNIT_PRICE = { year: 2026, service: "방문요양", grade: "1등급", minMinutes: 30, maxMinutes: 60, basePrice: 16_000 };
const ATTENDANCE = { staffId: "s1", staffName: "복지", date: "2026-11-20", type: "annual", note: "" };

const ROUTES: RouteCase[] = [
  // 할 일·패턴 — 편집자(겸직 포함). 담당·대상자·인력 판정은 todos.test.ts·patterns.test.ts.
  { name: "POST /api/todos", call: send(todosPost, "POST", "/api/todos", { items: [{ date: "2026-11-20", clientId: "c1", content: "보호자 상담" }] }),
    allowed: EDITORS, deniedWith: "editor-required" },
  { name: "DELETE /api/todos", call: send(todosDelete, "DELETE", "/api/todos", { ids: ["t1"] }), allowed: EDITORS, deniedWith: "editor-required" },
  { name: "PATCH /api/todos/[id]/done", call: send(todoDone, "PATCH", "/api/todos/t1/done", { isDone: true }, { id: "t1" }),
    allowed: EDITORS, deniedWith: "editor-required" },
  { name: "POST /api/patterns", call: send(patternsPost, "POST", "/api/patterns", { items: [PATTERN] }), allowed: EDITORS, deniedWith: "editor-required" },
  { name: "DELETE /api/patterns", call: send(patternsDelete, "DELETE", "/api/patterns", { ids: ["p1"] }), allowed: EDITORS, deniedWith: "editor-required" },
  { name: "PATCH /api/patterns/[id]/active", call: send(patternActive, "PATCH", "/api/patterns/p1/active", { isActive: false }, { id: "p1" }),
    allowed: EDITORS, deniedWith: "editor-required" },
  // 관리 화면 — admin만(겸직 포함). 사회복지사·주거코치·지원인력은 조회만(rules).
  { name: "GET /api/holidays", call: send(holidaysGet, "GET", "/api/holidays?year=2026&month=10"), allowed: ADMINS, deniedWith: "admin-required" },
  { name: "PUT /api/holidays", call: send(holidaysPut, "PUT", "/api/holidays", { holidayApiKey: "new-key" }), allowed: ADMINS, deniedWith: "admin-required" },
  // 키는 저장 여부만 — 원문은 어느 역할에도 돌려주지 않는다(B5-027, api-key.test.ts).
  { name: "GET /api/holidays/api-key", call: send(holidayApiKeyGet, "GET", "/api/holidays/api-key"), allowed: ADMINS, deniedWith: "admin-required" },
  { name: "POST /api/holidays", call: send(holidaysPost, "POST", "/api/holidays", { items: [{ date: "2026-10-02", name: "임시공휴일" }] }),
    allowed: ADMINS, deniedWith: "admin-required" },
  { name: "DELETE /api/holidays", call: send(holidaysDelete, "DELETE", "/api/holidays", { ids: ["2026-10-03"] }), allowed: ADMINS, deniedWith: "admin-required" },
  { name: "PUT /api/house-coach-config", call: send(houseCoachConfigPut, "PUT", "/api/house-coach-config", { presets: [], coachParams: {} }),
    allowed: ADMINS, deniedWith: "admin-required" },
  { name: "POST /api/monthly-rates", call: send(monthlyRatesPost, "POST", "/api/monthly-rates", { scope: "payroll", year: 2026, month: 11, defaultRate: 10_030, rates: {} }),
    allowed: ADMINS, deniedWith: "admin-required" },
  { name: "POST /api/unit-prices", call: send(unitPricesPost, "POST", "/api/unit-prices", { items: [UNIT_PRICE] }), allowed: ADMINS, deniedWith: "admin-required" },
  { name: "DELETE /api/unit-prices", call: send(unitPricesDelete, "DELETE", "/api/unit-prices", { ids: ["up1"] }), allowed: ADMINS, deniedWith: "admin-required" },
  { name: "POST /api/staff-attendance", call: send(attendancePost, "POST", "/api/staff-attendance", { items: [ATTENDANCE] }), allowed: ADMINS, deniedWith: "admin-required" },
  { name: "PUT /api/staff-attendance", call: send(attendancePut, "PUT", "/api/staff-attendance", { staffId: "s1", days: 15 }), allowed: ADMINS, deniedWith: "admin-required" },
  { name: "DELETE /api/staff-attendance", call: send(attendanceDelete, "DELETE", "/api/staff-attendance", { ids: ["att1"] }), allowed: ADMINS, deniedWith: "admin-required" },
  { name: "PUT /api/team-config", call: send(teamConfigPut, "PUT", "/api/team-config", { teams: ["1팀", "2팀"] }), allowed: ADMINS, deniedWith: "admin-required" },
];

const fetchMock = vi.fn();
let actorUid = "";

/** 인증 경계 밖에서 라우트가 건드린 것 — 본인 사용자 문서·점검 플래그 읽기는 경계의 몫이라 뺀다. */
function routeTouches(): string[] {
  return [
    ...fakeFirebase.log.filter((entry) => entry !== `get users/${actorUid}` && entry !== "get systemOperations/data-reset"),
    ...fakeFirebase.authCalls,
    ...fetchMock.mock.calls.map(() => "fetch"),
  ];
}

function seedActor(actor: Actor, over: Record<string, unknown> = {}): string {
  actorUid = actor;
  return seedFakeUser(actor, ACTORS[actor], over);
}

beforeEach(() => {
  invalidateMaintenanceFlagCache();
  resetFakeFirebase();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ response: { header: { resultCode: "00" }, body: { items: "" } } }) });
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
  // 허용 경로가 끝까지 도는 최소 세계 — 모든 행위자와 지원인력 w1이 담당인 활성 대상자 c1, 그 대상자의 할 일 t1·패턴 p1,
  // 사회복지사 s1(근태 대상), 공휴일 하나, 단가·근태 한 건, 공휴일 API 키.
  seedFakeUser("w1", ["worker"]);
  seedFakeUser("s1", ["staff"]);
  const docs: Array<[string, Record<string, unknown>]> = [
    ["clients/c1", { name: "김민수", isActive: true, team: "1팀", assignedStaffIds: [...ALL_ACTORS, "w1"] }],
    ["todos/t1", { date: "2026-11-20", clientId: "c1", clientName: "김민수", content: "상담", isDone: false, visibleToWorkers: false }],
    ["patterns/p1", { ...PATTERN, clientName: "김민수", workerName: "w1", holidayPolicy: "include" }],
    ["holidays/2026-10-03", { name: "개천절" }],
    ["unitPrices/up1", UNIT_PRICE],
    ["staffAttendance/att1", ATTENDANCE],
    ["settings/apiConfig", { holidayApiKey: "key" }],
  ];
  docs.forEach(([path, data]) => fakeFirebase.docs.set(path, data));
  fakeFirebase.log.length = 0;
});

afterEach(() => vi.unstubAllGlobals());

describe.each(ROUTES)("$name", (route) => {
  it.each(ALL_ACTORS)("%s", async (actor) => {
    const response = await route.call(seedActor(actor));
    if (route.allowed.includes(actor)) {
      expect(response.status).toBe(200);
      expect(routeTouches().length).toBeGreaterThan(0);
      return;
    }
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 403, body: { error: route.deniedWith } });
    expect(routeTouches()).toEqual([]);
  });

  it.each([
    ["토큰 없음", null, {}, false, 401, "missing-token"],
    ["폐기·위조된 토큰", "Bearer revoked", {}, false, 401, "invalid-token"],
    ["사용 중지 계정", undefined, { isActive: false }, false, 403, "active-user-required"],
    ["역할 없는 문서", undefined, { roles: [], role: "unknown" }, false, 403, "active-user-required"],
    ["임시 비밀번호", undefined, { mustChangePassword: true }, false, 403, "must-change-password"],
    ["점검 중", undefined, {}, true, 503, "maintenance-mode"],
  ] as const)("허용 역할이어도 %s이면 막고 아무것도 건드리지 않는다", async (_label, header, userOver, maintenance, status, code) => {
    const authorization = seedActor(route.allowed[0], userOver);
    if (maintenance) fakeFirebase.docs.set("systemOperations/data-reset", { status: "running", updatedAt: new Date().toISOString() });
    const response = await route.call(header === undefined ? authorization : header);
    expect({ status: response.status, body: await response.json() }).toEqual({ status, body: { error: code } });
    expect(routeTouches()).toEqual([]);
  });

  it("토큰 폐기 확인은 하지 않는다(요청마다 Auth 호출을 늘리지 않는다)", async () => {
    expect((await route.call(seedActor(route.allowed[0]))).status).toBe(200);
    expect(fakeFirebase.checkRevoked).toEqual([false]);
  });
});

// 지운(비활성) 대상자의 할 일 — 편집자 역할(겸직·역할 순서 포함)마다(사용자 결정 2026-11-25). 관리자 역할이 있으면 관리자로 옮기고·지우고·
// 표시하고(정리는 관리자 몫), 사회복지사(관리자 아님)는 담당이었어도 없는 대상자와 같은 404 client-not-found이고 아무것도 쓰지 않는다.
const GONE_TODO_ROUTES: Array<{ name: string; call: Call }> = [
  { name: "DELETE /api/todos", call: send(todosDelete, "DELETE", "/api/todos", { ids: ["t9"] }) },
  { name: "PATCH /api/todos/[id]/done", call: send(todoDone, "PATCH", "/api/todos/t9/done", { isDone: true }, { id: "t9" }) },
  { name: "POST /api/todos (활성 담당 대상자로 옮기기)",
    call: send(todosPost, "POST", "/api/todos", { items: [{ id: "t9", date: "2026-11-20", clientId: "c1", content: "상담" }] }) },
];

describe.each(GONE_TODO_ROUTES)("$name — 지운 대상자의 할 일", (route) => {
  it.each(EDITORS)("%s", async (actor) => {
    fakeFirebase.docs.set("clients/c9", { name: "박지운", isActive: false, team: "1팀", assignedStaffIds: [...ALL_ACTORS, "w1"] });
    fakeFirebase.docs.set("todos/t9", { date: "2026-11-20", clientId: "c9", clientName: "박지운", content: "상담", isDone: false, visibleToWorkers: false });
    const response = await route.call(seedActor(actor));
    if (ADMINS.includes(actor)) {
      expect(response.status).toBe(200);
      expect(fakeFirebase.writes.some((write) => write.path === "todos/t9")).toBe(true);
      return;
    }
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 404, body: { error: "client-not-found" } });
    expect(fakeFirebase.writes).toEqual([]);
  });
});
