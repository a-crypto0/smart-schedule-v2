// src/server/routes/mutationRoutes.access.test.ts
// 쓰기 라우트의 **인가 행렬**(A3-008) — 라우트 × 역할(겸직·역할 순서 포함) × 인증 상태. 조회 라우트 행렬(`readRoutes.access.test.ts`)과
// 같은 방식으로 인증 경계(`requireAdmin`·`requireScheduleEditor`)를 **그대로** 돌리고 그 아래(토큰 확인·사용자 문서·점검 플래그·Firestore)만
// 가짜로 둔다. 라우트별 테스트는 경계를 흉내 내 역할을 직접 건네므로, "어느 경계를 부르는가"와 겸직의 합집합 판정은 여기서만 본다.
//  - 허용: 200이고 무언가를 읽거나 쓴다. 거부: 라우트의 코드(403)이고 **아무것도 읽거나 쓰지 않는다**(사용자 문서·점검 플래그 밖 읽기·
//    트랜잭션·배치·레이트리밋 0).
//  - 인증 상태(토큰 없음·폐기·사용 중지·역할 없음·임시 비밀번호·점검 중)는 허용 역할로 보내도 같은 코드로 막히고 아무것도 건드리지 않는다.
//  - 토큰 폐기 확인(`checkRevoked`)은 민감 경로(`/api/admin/*`)만 — 이 쓰기 라우트들은 요청마다 Auth 호출을 늘리지 않는다.
// 계약은 CLAUDE.md "서버 API 경계" 표: 주거코치 근무는 admin 전용, 대상자는 편집자(만들기·삭제는 admin, staff는 담당인 활성 대상자 서비스 설정만 —
// 지운 대상자는 없는 대상자와 같은 404, 맨 아래 표),
// 시나리오는 편집자(만든 사람 + admin — 소유자 판정은 `schedule-scenarios.test.ts`), 근무 불가는 admin·staff만(읽기 포함 — 문서 1건에 전 인력의
// 사정이 들어 있다).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { UserRole } from "@/types";

type Filter = [field: string, op: string, value: unknown];

const fake = vi.hoisted(() => {
  const state = {
    /** 모든 문서(경로 → 데이터). `users/*`·`systemOperations/*`를 `doc().get()`으로 읽는 것은 인증 경계라 세지 않는다. */
    docs: new Map<string, Record<string, unknown>>(),
    maintenance: false,
    /** `verifyIdToken`의 두 번째 인자(토큰 폐기 확인) 기록. */
    checkRevoked: [] as boolean[],
    /** 인증 밖에서 라우트가 건드린 것 — 읽기·쿼리·트랜잭션·배치·쓰기·레이트리밋. 거부면 비어 있어야 한다. */
    touched: [] as string[],
  };
  let autoId = 0;
  const snapshot = (path: string) => ({
    id: path.slice(path.indexOf("/") + 1),
    exists: state.docs.has(path),
    data: () => state.docs.get(path),
  });
  const matches = (data: Record<string, unknown> | undefined, [field, op, value]: Filter) => {
    const actual = data?.[field];
    if (op === "==") return actual === value;
    if (op === "in") return (value as unknown[]).includes(actual);
    if (op === ">=") return String(actual) >= String(value);
    if (op === "<=") return String(actual) <= String(value);
    throw new Error(`가짜 쿼리가 모르는 연산자: ${op}`);
  };
  type Query = { name: string; filters: Filter[] };
  const runQuery = ({ name, filters }: Query) => {
    const docs = [...state.docs.keys()]
      .filter((path) => path.startsWith(`${name}/`) && filters.every((filter) => matches(state.docs.get(path), filter)))
      .map(snapshot);
    return { docs, empty: docs.length === 0, size: docs.length };
  };
  const query = (name: string, filters: Filter[]): Query & Record<string, unknown> => ({
    name,
    filters,
    where: (field: string, op: string, value: unknown) => query(name, [...filters, [field, op, value]]),
    limit: () => query(name, filters),
    get: async () => (state.touched.push(`query ${name}`), runQuery({ name, filters })),
  });
  const doc = (name: string, id?: string) => {
    const docId = id ?? `auto-${++autoId}`;
    const path = `${name}/${docId}`;
    return {
      id: docId,
      path,
      get: async () => {
        if (name === "systemOperations") return { id: docId, exists: true, data: () => (state.maintenance ? { status: "running", updatedAt: new Date().toISOString() } : undefined) };
        if (name !== "users") state.touched.push(`get ${path}`);
        return snapshot(path);
      },
    };
  };
  const write = (kind: string) => (ref: { path: string }) => { state.touched.push(`${kind} ${ref.path}`); };
  const transaction = {
    get: async (target: { path?: string } & Partial<Query>) => {
      if (target.filters) return (state.touched.push(`tx.query ${target.name}`), runQuery(target as Query));
      state.touched.push(`tx.get ${target.path}`);
      return snapshot(target.path!);
    },
    getAll: async (...refs: Array<{ path: string }>) => {
      state.touched.push(`tx.getAll ${refs.map((ref) => ref.path).join(",")}`);
      return refs.map((ref) => snapshot(ref.path));
    },
    set: write("set"),
    update: write("update"),
    delete: write("delete"),
  };
  const db = {
    collection: (name: string) => ({
      doc: (id?: string) => doc(name, id),
      where: (field: string, op: string, value: unknown) => query(name, [[field, op, value]]),
    }),
    getAll: async (...refs: Array<{ path: string }>) => {
      state.touched.push(`getAll ${refs.map((ref) => ref.path).join(",")}`);
      return refs.map((ref) => snapshot(ref.path));
    },
    runTransaction: async (fn: (tx: typeof transaction) => Promise<unknown>) => {
      state.touched.push("transaction");
      return fn(transaction);
    },
    batch: () => ({ set: write("set"), update: write("update"), delete: write("delete"), commit: async () => { state.touched.push("commit"); } }),
  };
  return Object.assign(state, { db });
});

vi.mock("firebase-admin/app", () => ({ getApps: () => [{ options: {} }], initializeApp: vi.fn(), cert: vi.fn() }));
vi.mock("firebase-admin/auth", () => ({
  getAuth: () => ({
    verifyIdToken: async (token: string, checkRevoked: boolean) => {
      fake.checkRevoked.push(checkRevoked);
      if (token === "revoked") throw Object.assign(new Error("The Firebase ID token has been revoked."), { code: "auth/id-token-revoked" });
      return { uid: token, auth_time: 1 };
    },
  }),
}));
// FieldValue·FieldPath는 진짜(가용성 라우트가 `new FieldPath`로 경로를 만든다) — Firestore 인스턴스만 가짜다.
vi.mock("@/server/firebase/firestore", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/server/firebase/firestore")>(),
  getFirestore: () => fake.db,
}));
vi.mock("@/server/security/rateLimit", () => ({
  consumeMutationRateLimit: async () => { fake.touched.push("rateLimit"); },
}));

import { invalidateMaintenanceFlagCache } from "@/server/firebase/admin";
import { DELETE as houseCoachDelete, POST as houseCoachPost } from "./house-coach-shifts";
import { DELETE as clientsDelete, POST as clientsPost } from "./clients";
import { DELETE as scenarioDelete, PATCH as scenarioPatch, POST as scenarioPost } from "./schedule-scenarios";
import {
  DELETE as availabilityDelete,
  GET as availabilityGet,
  PUT as availabilityPut,
} from "./worker-availability";

/** 행위자 — uid가 곧 이름이다(`Bearer <uid>`). 겸직은 합집합이고 역할 순서(`roles[0]` = 대표 역할)와 무관해야 한다. */
const ACTORS = {
  admin: ["admin"],
  staff: ["staff"],
  coach: ["coach"],
  worker: ["worker"],
  "admin+worker": ["admin", "worker"],
  "admin+staff": ["admin", "staff"],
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
const ADMINS: Actor[] = ["admin", "admin+worker", "admin+staff", "staff+admin", "coach+admin"];
const EDITORS: Actor[] = [...ADMINS, "staff", "staff+worker", "staff+coach", "worker+staff"];

type Handler = (request: NextRequest) => Promise<Response>;
type Call = (authorization: string | null) => Promise<Response>;

function send(handler: Handler, method: string, path: string, body?: unknown): Call {
  return (authorization) => handler(new NextRequest(`https://example.test${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(authorization ? { Authorization: authorization } : {}) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  }));
}

/** 편집자가 아니면 `editor-required`, 편집자인데 관리자가 아니면 `admin-required` — 관리자 전용 작업을 편집자 경계 뒤에서 막는 라우트. */
const adminOnlyBehindEditor = (actor: Actor) => (EDITORS.includes(actor) ? "admin-required" : "editor-required");

interface RouteCase {
  name: string;
  call: Call;
  /** 200을 받는 역할 — 나머지는 `deniedWith`로 403. */
  allowed: readonly Actor[];
  deniedWith: string | ((actor: Actor) => string);
  /** 행위자별 세계(예: 그 사람의 시나리오). */
  seed?: (actor: Actor) => void;
}

const HOUSE_COACH_ITEM = { coachId: "coach-1", date: "2026-07-02", startTime: "09:00", endTime: "13:00", isOvernightEnd: false, note: "" };

const ROUTES: RouteCase[] = [
  // 주거코치 근무표는 관리자 전용 — 사회복지사·지원인력·주거코치는 조회만.
  { name: "POST /api/house-coach-shifts", call: send(houseCoachPost, "POST", "/api/house-coach-shifts", { items: [HOUSE_COACH_ITEM] }),
    allowed: ADMINS, deniedWith: "admin-required" },
  { name: "DELETE /api/house-coach-shifts", call: send(houseCoachDelete, "DELETE", "/api/house-coach-shifts", { ids: ["shift-1"] }),
    allowed: ADMINS, deniedWith: "admin-required" },
  // 담당 대상자의 서비스 설정 — 사회복지사(겸직 포함)도 쓴다(담당·필드 판정은 clients.test.ts).
  { name: "POST /api/clients (담당 대상자 서비스 설정)", call: send(clientsPost, "POST", "/api/clients", { items: [{ id: "c1", data: { defaultSessionHours: 2 } }] }),
    allowed: EDITORS, deniedWith: "editor-required" },
  { name: "POST /api/clients (새 대상자)", call: send(clientsPost, "POST", "/api/clients", { items: [{ data: { name: "새 대상자" } }] }),
    allowed: ADMINS, deniedWith: adminOnlyBehindEditor },
  { name: "DELETE /api/clients", call: send(clientsDelete, "DELETE", "/api/clients", { ids: ["c1"] }),
    allowed: ADMINS, deniedWith: adminOnlyBehindEditor },
  { name: "POST /api/schedule-scenarios", call: send(scenarioPost, "POST", "/api/schedule-scenarios", { name: "7월안", year: 2026, month: 7, snapshot: [] }),
    allowed: EDITORS, deniedWith: "editor-required" },
  { name: "DELETE /api/schedule-scenarios (내 시나리오)", call: send(scenarioDelete, "DELETE", "/api/schedule-scenarios", { id: "sc1" }),
    allowed: EDITORS, deniedWith: "editor-required",
    seed: (actor) => fake.docs.set("scheduleScenarios/sc1", { name: "7월안", year: 2026, month: 7, snapshot: [], ownerId: actor }) },
  { name: "PATCH /api/schedule-scenarios (내 시나리오 반영 결과)", call: send(scenarioPatch, "PATCH", "/api/schedule-scenarios", { id: "sc1", outcome: "promoted", added: 1, deleted: 0 }),
    allowed: EDITORS, deniedWith: "editor-required",
    seed: (actor) => fake.docs.set("scheduleScenarios/sc1", { name: "7월안", year: 2026, month: 7, snapshot: [], ownerId: actor }) },
  // 근무 불가 — 읽기도 admin·staff만. 주거코치·지원인력에게 열면 인력 명단과 남의 사정이 한 번에 열린다.
  { name: "GET /api/worker-availability", call: send(availabilityGet, "GET", "/api/worker-availability?month=2026-07"),
    allowed: EDITORS, deniedWith: "editor-required" },
  { name: "PUT /api/worker-availability", call: send(availabilityPut, "PUT", "/api/worker-availability", { workerId: "w1", weekly: null }),
    allowed: EDITORS, deniedWith: "editor-required" },
  { name: "DELETE /api/worker-availability", call: send(availabilityDelete, "DELETE", "/api/worker-availability", { workerId: "w1" }),
    allowed: EDITORS, deniedWith: "editor-required" },
];

function seedActor(actor: Actor, over: Record<string, unknown> = {}): string {
  const roles = ACTORS[actor];
  fake.docs.set(`users/${actor}`, { name: actor, role: roles[0], roles: [...roles], isActive: true, ...over });
  return `Bearer ${actor}`;
}

beforeEach(() => {
  invalidateMaintenanceFlagCache();
  fake.docs.clear();
  fake.maintenance = false;
  fake.checkRevoked.length = 0;
  fake.touched.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
  // 허용 경로가 끝까지 도는 최소 세계 — 주거코치 coach-1·근무 shift-1, 지원인력 w1, 모든 행위자가 담당인 활성 대상자 c1.
  fake.docs.set("users/coach-1", { name: "김코치", role: "coach", roles: ["coach"], isActive: true });
  fake.docs.set("users/w1", { name: "인력", role: "worker", roles: ["worker"], isActive: true });
  fake.docs.set("houseCoachShifts/shift-1", { ...HOUSE_COACH_ITEM, date: "2026-07-09", coachName: "김코치" });
  fake.docs.set("clients/c1", { name: "김민수", isActive: true, team: "1팀", assignedStaffIds: ALL_ACTORS });
});

describe.each(ROUTES)("$name", (route) => {
  it.each(ALL_ACTORS)("%s", async (actor) => {
    route.seed?.(actor);
    const response = await route.call(seedActor(actor));
    if (route.allowed.includes(actor)) {
      expect(response.status).toBe(200);
      expect(fake.touched.length).toBeGreaterThan(0);
      return;
    }
    const code = typeof route.deniedWith === "function" ? route.deniedWith(actor) : route.deniedWith;
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 403, body: { error: code } });
    expect(fake.touched).toEqual([]);
  });

  it.each([
    ["토큰 없음", null, {}, false, 401, "missing-token"],
    ["폐기·위조된 토큰", "Bearer revoked", {}, false, 401, "invalid-token"],
    ["사용 중지 계정", undefined, { isActive: false }, false, 403, "active-user-required"],
    ["역할 없는 문서", undefined, { roles: [], role: "unknown" }, false, 403, "active-user-required"],
    ["임시 비밀번호", undefined, { mustChangePassword: true }, false, 403, "must-change-password"],
    ["점검 중", undefined, {}, true, 503, "maintenance-mode"],
  ] as const)("허용 역할이어도 %s이면 막고 아무것도 건드리지 않는다", async (_label, header, userOver, maintenance, status, code) => {
    route.seed?.(route.allowed[0]);
    const authorization = seedActor(route.allowed[0], userOver);
    fake.maintenance = maintenance;
    const response = await route.call(header === undefined ? authorization : header);
    expect({ status: response.status, body: await response.json() }).toEqual({ status, body: { error: code } });
    expect(fake.touched).toEqual([]);
  });

  it("토큰 폐기 확인은 하지 않는다(요청마다 Auth 호출을 늘리지 않는다)", async () => {
    route.seed?.(route.allowed[0]);
    expect((await route.call(seedActor(route.allowed[0]))).status).toBe(200);
    expect(fake.checkRevoked).toEqual([false]);
  });
});

// 지운(비활성) 대상자 — 편집자 역할(겸직·역할 순서 포함)마다(사용자 결정 2026-11-25). 관리자 역할이 있으면 관리자로 고치고(정리는 관리자 몫),
// 사회복지사(관리자 아님)는 담당이었어도 없는 대상자와 같은 404 client-not-found이고 대상자 문서를 읽은 뒤 아무것도 쓰지 않는다.
describe("POST /api/clients — 지운 대상자의 서비스 설정", () => {
  it.each(EDITORS)("%s", async (actor) => {
    fake.docs.set("clients/c9", { name: "박지운", isActive: false, team: "1팀", assignedStaffIds: ALL_ACTORS });
    const response = await send(clientsPost, "POST", "/api/clients", { items: [{ id: "c9", data: { defaultSessionHours: 2 } }] })(seedActor(actor));
    if (ADMINS.includes(actor)) {
      expect(response.status).toBe(200);
      expect(fake.touched).toContain("update clients/c9");
      return;
    }
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 404, body: { error: "client-not-found" } });
    expect(fake.touched).toEqual(["transaction", "tx.getAll clients/c9"]);
  });
});
