// src/server/routes/readRoutes.access.test.ts
// rules를 우회하는 조회 라우트의 **인가 행렬**(A3-006) — 라우트 × 역할(겸직 포함) × 인증 상태.
//
// 라우트별 테스트는 인증 경계(`requireActiveUser`·`requireAdmin`·`requireScheduleEditor`)를 흉내 내 역할을 직접 건넨다.
// 그래서 "이 라우트가 어느 경계를 부르는가"(편집자·관리자·활성 사용자), 겸직의 합집합 판정, 점검 중·토큰 폐기 확인
// 여부는 어디에서도 시험되지 않았다. 여기서는 경계를 **그대로** 돌리고 그 아래(Admin SDK — 토큰 확인·사용자 문서·
// 점검 플래그·Firestore)만 가짜로 둔다. 캐시·집계 계산은 각 라우트 테스트가 보므로 여기서는 부른 사실만 센다.
//  - 허용: 200. 거부: 라우트의 코드(403)이고 **아무 데이터도 읽지 않는다**(사용자 문서·점검 플래그 밖 읽기·캐시·레이트리밋 0).
//    거부 대신 거르는 라우트에서 rules가 아무것도 열지 않는 역할은 200 + 빈 결과이고, 역시 아무것도 읽지 않는다.
//  - 인증 상태(토큰 없음·폐기·사용 중지·임시 비밀번호·점검 중)는 허용 역할로 보내도 같은 코드로 막히고 읽지 않는다.
//  - 토큰 폐기 확인(`checkRevoked`)은 민감 경로(`/api/admin/*`)만 — 조회 라우트는 요청마다 Auth 호출을 늘리지 않는다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { UserRole } from "@/types";

type Filter = [field: string, op: string, value: unknown];

const fake = vi.hoisted(() => {
  const state = {
    /** `users/{uid}` — 인증 경계가 읽는다(세지 않는다). */
    users: new Map<string, Record<string, unknown>>(),
    /** 그 밖의 문서(`clients/c1`·`directories/workers` …) — 라우트가 읽으면 `touched`에 남는다. */
    docs: new Map<string, Record<string, unknown>>(),
    maintenance: false,
    /** `verifyIdToken`의 두 번째 인자(토큰 폐기 확인) 기록. */
    checkRevoked: [] as boolean[],
    /** 인증 밖에서 라우트가 건드린 것 — 문서 읽기·쿼리·트랜잭션·캐시·레이트리밋. 거부면 비어 있어야 한다. */
    touched: [] as string[],
  };
  const matches = (data: Record<string, unknown> | undefined, [field, op, value]: Filter) => {
    const actual = data?.[field];
    if (op === "array-contains") return Array.isArray(actual) && actual.includes(value);
    if (op === "==") return actual === value;
    throw new Error(`가짜 쿼리가 모르는 연산자: ${op}`);
  };
  const snapshot = (path: string) => ({ id: path.slice(path.indexOf("/") + 1), exists: state.docs.has(path), data: () => state.docs.get(path) });
  const query = (name: string, filters: Filter[]) => ({
    where: (field: string, op: string, value: unknown) => query(name, [...filters, [field, op, value]]),
    get: async () => {
      state.touched.push(`query ${name}`);
      const docs = [...state.docs.keys()]
        .filter((path) => path.startsWith(`${name}/`) && filters.every((filter) => matches(state.docs.get(path), filter)))
        .map(snapshot);
      return { docs, empty: docs.length === 0, size: docs.length };
    },
  });
  const doc = (name: string, id: string) => ({
    id,
    path: `${name}/${id}`,
    get: async () => {
      if (name === "users") return { id, exists: state.users.has(id), data: () => state.users.get(id) };
      if (name === "systemOperations") return { id, exists: true, data: () => (state.maintenance ? { status: "running", updatedAt: new Date().toISOString() } : undefined) };
      state.touched.push(`get ${name}/${id}`);
      return snapshot(`${name}/${id}`);
    },
  });
  const db = {
    collection: (name: string) => ({
      doc: (id: string) => doc(name, id),
      where: (field: string, op: string, value: unknown) => query(name, [[field, op, value]]),
    }),
    getAll: async (...refs: Array<{ path: string }>) => {
      state.touched.push(`getAll ${refs.map((ref) => ref.path).join(",")}`);
      return refs.map((ref) => snapshot(ref.path));
    },
    // 사전 판정의 읽기 전용 트랜잭션 — 판정 자체는 check.test.ts가 본다. 여기서는 열었는지만.
    runTransaction: async () => {
      state.touched.push("transaction");
      return { ok: true, items: [{ hasWarning: false, dailyLimitExcess: null }] };
    },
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
vi.mock("@/server/firebase/firestore", () => ({
  getFirestore: () => fake.db,
  FieldPath: { documentId: () => "__name__" },
  FieldValue: { delete: () => "<delete>", increment: (by: number) => ({ increment: by }) },
}));
vi.mock("@/server/cache/reportCache", () => ({
  getOrComputeClientMonthSchedules: async () => { fake.touched.push("clientMonth"); return []; },
  getOrComputeWorkerMonthSchedules: async () => { fake.touched.push("workerMonth"); return []; },
  getOrComputePayrollSummary: async () => { fake.touched.push("payroll"); return { rows: [] }; },
  getOrComputeSelfPaySummary: async () => { fake.touched.push("selfPay"); return { rows: [] }; },
}));
vi.mock("@/server/cache/monthlyUsageCache", () => ({
  getOrComputeMonthlyUsage: async () => { fake.touched.push("monthlyUsage"); return { entries: [], pendingMonths: [] }; },
}));
vi.mock("@/server/access/staffClientScope", () => ({
  readStaffVisibleClientIds: async () => { fake.touched.push("staffScope"); return new Set<string>(); },
}));
vi.mock("@/server/security/rateLimit", () => ({
  consumeScopedRateLimit: async (_db: unknown, scope: string) => { fake.touched.push(`rateLimit ${scope}`); },
  consumeMutationRateLimit: async () => { fake.touched.push("rateLimit schedule"); },
}));
vi.mock("@/server/directory/rebuildDerivedDocs", () => ({
  rebuildDerivedDocs: async () => { fake.touched.push("rebuild"); },
}));
vi.mock("@/server/monitoring/firestoreUsage", () => ({
  getFirestoreUsageToday: async () => { fake.touched.push("usage"); return { status: "unavailable", reason: "not-configured" }; },
}));

import { invalidateMaintenanceFlagCache } from "@/server/firebase/admin";
import { GET as byClients } from "./schedules/by-clients";
import { GET as byWorkers } from "./schedules/by-workers";
import { GET as mySchedules } from "./schedules/mine";
import { GET as workerSummary } from "./schedules/worker-summary";
import { POST as scheduleCheck } from "./schedules/check";
import { GET as monthlyUsage } from "./reports/monthly-usage";
import { GET as payroll } from "./reports/payroll";
import { GET as selfPay } from "./reports/self-pay";
import { GET as myClients } from "./clients/mine";
import { GET as clientSearch } from "./clients/search";
import { GET as myAvailability } from "./worker-availability/mine";
import { GET as readUsage } from "./admin/read-usage";
import { GET as todayReads } from "./read-usage";
import { GET as readMeterCard } from "./admin/read-meter";

/** 행위자 — uid가 곧 이름이다(`Bearer <uid>`). 겸직은 합집합으로 판정돼야 한다. */
const ACTORS = {
  admin: ["admin"],
  staff: ["staff"],
  coach: ["coach"],
  worker: ["worker"],
  "admin+worker": ["admin", "worker"],
  "staff+worker": ["staff", "worker"],
  "coach+worker": ["coach", "worker"],
  "staff+coach": ["staff", "coach"],
  // 역할 순서를 바꾼 겸직(대표 역할 `roles[0]`이 worker) — 권한은 합집합이라 순서와 무관해야 한다(설계 D3-05).
  "worker+admin": ["worker", "admin"],
  "worker+staff": ["worker", "staff"],
  "worker+coach": ["worker", "coach"],
} as const satisfies Record<string, readonly UserRole[]>;
type Actor = keyof typeof ACTORS;
const ALL_ACTORS = Object.keys(ACTORS) as Actor[];
const EDITORS: Actor[] = ["admin", "staff", "admin+worker", "staff+worker", "staff+coach", "worker+admin", "worker+staff"];
const ADMINS: Actor[] = ["admin", "admin+worker", "worker+admin"];
/** 지원인력 역할이 있는 행위자(겸직·순서 무관). */
const WORKER_ROLE: Actor[] = ["worker", "admin+worker", "staff+worker", "coach+worker", "worker+admin", "worker+staff", "worker+coach"];

type Call = (authorization: string | null) => Promise<Response>;

function get(handler: (request: NextRequest) => Promise<Response>, path: string, query: string): Call {
  return (authorization) => handler(new NextRequest(`https://example.test${path}?${query}`, {
    headers: authorization ? { Authorization: authorization } : {},
  }));
}

function post(handler: (request: NextRequest) => Promise<Response>, path: string, body: unknown): Call {
  return (authorization) => handler(new NextRequest(`https://example.test${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(authorization ? { Authorization: authorization } : {}) },
    body: JSON.stringify(body),
  }));
}

/** 읽기 계측을 켠 채 부른다(`READ_METER=1`) — 단위 테스트에서는 기본으로 꺼진다. */
function withReadMeter(call: Call): Call {
  return async (authorization) => {
    vi.stubEnv("READ_METER", "1");
    try {
      return await call(authorization);
    } finally {
      vi.unstubAllEnvs();
    }
  };
}

interface RouteCase {
  name: string;
  call: Call;
  /** 200을 받는 역할 — 나머지는 `empty`이거나 `deniedWith`로 403. 계약은 CLAUDE.md "서버 API 경계" 표와 각 라우트 주석. */
  allowed: readonly Actor[];
  deniedWith: string;
  /** 거부 대신 200 + 빈 결과(`body`)를 받고 아무것도 읽지 않는 역할 — rules가 그 데이터를 전혀 열지 않는다. */
  empty?: { actors: readonly Actor[]; body: unknown };
  /** 데이터 초기화(점검) 중에도 여는가 — 읽기량·읽기 나눠 보기 카드만(진행 상태를 봐야 한다). */
  allowsMaintenance?: boolean;
  /** 토큰 폐기를 Auth 백엔드에 묻는가 — 민감 경로(`/api/admin/*`)만. */
  checksRevoked?: boolean;
}

const CHECK_ITEM = { clientId: "c1", workerId: "w1", service: "활동지원", date: "2026-12-30", startTime: "09:00", endTime: "11:00", note: "" };

const ROUTES: RouteCase[] = [
  // 지원인력 전용 계정만 막는다 — 주거코치(겸직 포함)는 축소본, 편집자는 원본.
  { name: "GET /api/schedules/by-clients", call: get(byClients, "/api/schedules/by-clients", "year=2026&month=11&clientIds=c1"),
    allowed: ALL_ACTORS.filter((actor) => actor !== "worker"), deniedWith: "editor-required" },
  { name: "GET /api/schedules/by-workers", call: get(byWorkers, "/api/schedules/by-workers", "year=2026&month=11&workerIds=w1"),
    allowed: EDITORS, deniedWith: "editor-required" },
  // 본인 근무 — 토큰의 uid로만 읽고, rules에 schedules 읽기 분기가 있는 역할(admin·staff·worker, 겸직은 합집합)만 읽는다.
  // 주거코치 전용은 남은 담당이 있어도 빈 목록이다(본인 근무가 있는 세계는 mine.test.ts).
  { name: "GET /api/schedules/mine", call: get(mySchedules, "/api/schedules/mine", "year=2026&month=11"),
    allowed: ALL_ACTORS.filter((actor) => actor !== "coach"), deniedWith: "-",
    empty: { actors: ["coach"], body: { schedules: [] } } },
  { name: "GET /api/schedules/worker-summary", call: get(workerSummary, "/api/schedules/worker-summary", "workerId=w1&year=2026&month=9"),
    allowed: EDITORS, deniedWith: "editor-required" },
  { name: "POST /api/schedules/check", call: post(scheduleCheck, "/api/schedules/check", { items: [CHECK_ITEM] }),
    allowed: EDITORS, deniedWith: "editor-required" },
  // 달력(`useCalendarData`)과 같은 술어 `canEditScheduling`(A3-003).
  { name: "GET /api/reports/monthly-usage", call: get(monthlyUsage, "/api/reports/monthly-usage", "year=2026&through=11"),
    allowed: EDITORS, deniedWith: "editor-required" },
  { name: "GET /api/reports/payroll", call: get(payroll, "/api/reports/payroll", "year=2026&month=11"),
    allowed: ADMINS, deniedWith: "admin-required" },
  { name: "GET /api/reports/self-pay", call: get(selfPay, "/api/reports/self-pay", "year=2026&month=11"),
    allowed: ADMINS, deniedWith: "admin-required" },
  // 지원인력 역할이 있으면(겸직 포함) — 사회복지사·관리자는 rules가 대상자 문서를 직접 연다.
  { name: "GET /api/clients/mine", call: get(myClients, "/api/clients/mine", ""),
    allowed: WORKER_ROLE, deniedWith: "worker-required" },
  // 본인 근무 불가(D8-08) — 지원인력 역할이 있으면(겸직 포함) 본인 키만. 전 인력분은 관리자·사회복지사의 `/api/worker-availability`.
  { name: "GET /api/worker-availability/mine", call: get(myAvailability, "/api/worker-availability/mine", "month=2026-11"),
    allowed: WORKER_ROLE, deniedWith: "worker-required" },
  // 열거를 못 하는 주거코치와 어차피 전체를 읽는 관리자만 — 사회복지사에게 열면 담당 ∪ 팀 밖 이름이 샌다.
  { name: "GET /api/clients/search", call: get(clientSearch, "/api/clients/search", "q=김민"),
    allowed: ["admin", "coach", "admin+worker", "coach+worker", "staff+coach", "worker+admin", "worker+coach"], deniedWith: "editor-required" },
  // 일괄 패널의 하루 총량(설계 D7-05) — 근무표를 짜는 사람만. 시간대·쓰기는 아래 관리자 카드만.
  { name: "GET /api/read-usage", call: get(todayReads, "/api/read-usage", ""),
    allowed: EDITORS, deniedWith: "editor-required" },
  { name: "GET /api/admin/read-usage", call: get(readUsage, "/api/admin/read-usage", ""),
    allowed: ADMINS, deniedWith: "admin-required", allowsMaintenance: true, checksRevoked: true },
  // 계측을 켠 배포로 돌린다 — 꺼져 있으면 허용 역할도 아무것도 읽지 않는다(`admin/read-meter.test.ts`).
  { name: "GET /api/admin/read-meter", call: withReadMeter(get(readMeterCard, "/api/admin/read-meter", "")),
    allowed: ADMINS, deniedWith: "admin-required", allowsMaintenance: true, checksRevoked: true },
];

function seedActor(actor: Actor, over: Record<string, unknown> = {}): string {
  const roles = ACTORS[actor];
  fake.users.set(actor, { name: actor, role: roles[0], roles: [...roles], isActive: true, teams: ["1팀"], ...over });
  return `Bearer ${actor}`;
}

beforeEach(() => {
  invalidateMaintenanceFlagCache();
  fake.users.clear();
  fake.docs.clear();
  fake.maintenance = false;
  fake.checkRevoked.length = 0;
  fake.touched.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
  // 허용 경로가 끝까지 도는 최소 세계 — 활성 대상자 c1(모든 행위자 담당·1팀), 디렉터리 두 건(완전).
  fake.docs.set("clients/c1", { name: "김민수", isActive: true, team: "1팀", assignedStaffIds: ALL_ACTORS });
  fake.docs.set("directories/clients", { complete: true, entries: { c1: { name: "김민수", team: "1팀" } } });
  fake.docs.set("directories/workers", { complete: true, entries: { w1: { name: "인력", roles: ["worker"] } } });
});

describe.each(ROUTES)("$name", (route) => {
  it.each(ALL_ACTORS)("%s", async (actor) => {
    const response = await route.call(seedActor(actor));
    if (route.empty?.actors.includes(actor)) {
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(route.empty.body);
      expect(fake.touched).toEqual([]);
      return;
    }
    if (route.allowed.includes(actor)) {
      expect(response.status).toBe(200);
      expect(fake.touched.length).toBeGreaterThan(0);
      return;
    }
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: route.deniedWith });
    expect(fake.touched).toEqual([]);
  });

  it.each([
    ["토큰 없음", null, {}, false, 401, "missing-token"],
    ["폐기·위조된 토큰", "Bearer revoked", {}, false, 401, "invalid-token"],
    ["사용 중지 계정", undefined, { isActive: false }, false, 403, "active-user-required"],
    ["역할 없는 문서", undefined, { roles: [], role: "unknown" }, false, 403, "active-user-required"],
    ["임시 비밀번호", undefined, { mustChangePassword: true }, false, 403, "must-change-password"],
    ["점검 중", undefined, {}, true, 503, "maintenance-mode"],
  ] as const)("허용 역할이어도 %s이면 막고 읽지 않는다", async (_label, header, userOver, maintenance, status, code) => {
    const authorization = seedActor(route.allowed[0], userOver);
    fake.maintenance = maintenance;
    const response = await route.call(header === undefined ? authorization : header);
    if (maintenance && route.allowsMaintenance) {
      expect(response.status).toBe(200);
      return;
    }
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: code });
    expect(fake.touched).toEqual([]);
  });

  it(`토큰 폐기 확인은 ${route.checksRevoked ? "한다(민감 경로)" : "하지 않는다(요청마다 Auth 호출을 늘리지 않는다)"}`, async () => {
    expect((await route.call(seedActor(route.allowed[0]))).status).toBe(200);
    expect(fake.checkRevoked).toEqual([route.checksRevoked === true]);
  });
});
