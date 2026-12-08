// src/services/chunked-queries.test.ts
// `in` 쿼리를 9개씩 나눠 거는 구독·조회의 **리스너 수·쿼리 조건·합치는 순서·오류 경로**를 고정한다.
// 9개인 까닭: rules가 `in` 값(대상자)마다 get하고 사용자 문서를 한 번 더 get한다. 쿼리 요청의 접근 호출 상한은 10회라
// 10명 청크(11회)는 운영에서 거부될 수 있다 — 에뮬레이터는 20회까지 통과시켜 rules 테스트로는 못 잡는다(B5-024).
//
// 근무(대상자 축·지원인력 본인 축)·할 일·패턴 구독 4벌과 근무 일회성 조회 3벌이 같은 청크 루프를 각자 썼다
// (B2 중복 21·23·24). 하나(`subscribeInChunks`·`getDocsInChunks`)로 합칠 때 읽기 수와 rules 조건이 그대로인지
// 이 파일로 확인한다. ⚠️ 읽기 예산 규칙 2: staff·worker 조회에 `workerId` 축을 새로 걸면 안 되고(rules가 쿼리 전체를
// 거부한다), 지원인력의 근무는 `workerId == uid` 축, 할 일은 `visibleToWorkers == true`가 빠지면 안 된다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser } from "@/types";

interface Constraint { kind: string; field?: string; op?: string; value?: unknown }
interface QueryRef { name: string; constraints: Constraint[] }
type DocLike = { id: string; data: () => Record<string, unknown> };
interface Listener { q: QueryRef; next: (snap: { docs: DocLike[] }) => void; error: (err: unknown) => void; closed: boolean }

const fs = vi.hoisted(() => ({
  listeners: [] as Listener[],
  reads: [] as Array<{ q: QueryRef; server: boolean }>,
  notified: [] as string[],
}));

vi.mock("@/lib/firebase", () => ({ auth: { currentUser: null } }));
vi.mock("@/lib/firestore", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: (_db: unknown, name: string) => ({ name, constraints: [] }),
  doc: vi.fn(),
  documentId: vi.fn(),
  getCountFromServer: vi.fn(),
  limit: vi.fn(),
  query: (ref: QueryRef, ...constraints: Constraint[]) => ({ name: ref.name, constraints: [...ref.constraints, ...constraints] }),
  where: (field: string, op: string, value: unknown) => ({ kind: "where", field, op, value }),
  orderBy: (field: string) => ({ kind: "orderBy", field }),
  onSnapshot: (q: QueryRef, next: Listener["next"], error: Listener["error"]) => {
    const listener: Listener = { q, next, error, closed: false };
    fs.listeners.push(listener);
    return () => { listener.closed = true; };
  },
  getDocs: async (q: QueryRef) => { fs.reads.push({ q, server: false }); return { docs: [] }; },
  getDocsFromServer: async (q: QueryRef) => { fs.reads.push({ q, server: true }); return { docs: [] }; },
}));
vi.mock("@/utils/subscriptionError", () => ({ notifySubscriptionError: (context: string) => { fs.notified.push(context); } }));

import { subscribeSchedulesForClients } from "./client-month-schedules.service";
import { subscribeSchedulesByDateRangeForUser } from "./schedule.service";
import { subscribeTodosByDateRangeForUser, subscribeTodosByMonthForUser } from "./todo.service";
import { subscribeActivePatterns, subscribePatterns } from "./pattern.service";
import { fetchSchedulesByDateRangeForUser, fetchSchedulesForMutationScope } from "./schedule-queries.service";
import { fetchHouseCoachShiftsForCoaches } from "./house-coach.service";

const user = (uid: string, roles: AppUser["roles"]) => ({ uid, role: roles![0], roles }) as AppUser;
const WORKER = user("w1", ["worker"]);
const COACH_WORKER = user("cw1", ["coach", "worker"]);
const COACH = user("h1", ["coach"]);
const STAFF = user("s1", ["staff"]);
const ADMIN = user("a1", ["admin"]);

const ids25 = Array.from({ length: 25 }, (_, index) => `c${String(index).padStart(2, "0")}`);
const CHUNKS = [ids25.slice(0, 9), ids25.slice(9, 18), ids25.slice(18)];
const w = (field: string, op: string, value: unknown): Constraint => ({ kind: "where", field, op, value });
const o = (field: string): Constraint => ({ kind: "orderBy", field });
const doc = (id: string, data: Record<string, unknown>): DocLike => ({ id, data: () => data });
const queriesOf = (listeners: Listener[]) => listeners.map((listener) => listener.q);

beforeEach(() => {
  fs.listeners = [];
  fs.reads = [];
  fs.notified = [];
});

describe("근무 원본 구독 — 고른 대상자 축(subscribeSchedulesForClients)", () => {
  const range = [w("date", ">=", "2026-03-01"), w("date", "<=", "2026-03-31"), o("date"), o("startTime")];

  it("9명씩 3개 리스너 — clientId in + 기간 + 정렬", () => {
    subscribeSchedulesForClients("2026-03-01", "2026-03-31", ids25, () => {});
    expect(queriesOf(fs.listeners)).toEqual(CHUNKS.map((chunk) => ({ name: "schedules", constraints: [w("clientId", "in", chunk), ...range] })));
  });

  it("대상자가 없으면 리스너 없이 빈 목록을 바로 넘긴다", () => {
    const received: unknown[][] = [];
    subscribeSchedulesForClients("2026-03-01", "2026-03-31", [], (rows) => received.push(rows));
    expect(fs.listeners).toEqual([]);
    expect(received).toEqual([[]]);
  });

  it("청크 결과를 합쳐 날짜·시작 시각으로 정렬한다 — 같은 시각은 먼저 도착한 청크가 앞", () => {
    const received: string[][] = [];
    subscribeSchedulesForClients("2026-03-01", "2026-03-31", ids25, (rows) => received.push(rows.map((row) => row.id)));
    fs.listeners[2].next({ docs: [doc("late-tie", { date: "2026-03-02", startTime: "09:00" })] });
    fs.listeners[0].next({ docs: [doc("early-tie", { date: "2026-03-02", startTime: "09:00" }), doc("first", { date: "2026-03-01", startTime: "10:00" })] });
    // 앞서 도착한 청크를 다시 보내도 자리는 처음 도착한 순서 그대로다.
    fs.listeners[2].next({ docs: [doc("late-tie", { date: "2026-03-02", startTime: "09:00" })] });
    expect(received).toEqual([["late-tie"], ["first", "late-tie", "early-tie"], ["first", "late-tie", "early-tie"]]);
  });

  it("청크 하나가 실패하면 알리고 onError를 부른다. 해지하면 리스너를 모두 닫는다", () => {
    const errors: unknown[] = [];
    const stop = subscribeSchedulesForClients("2026-03-01", "2026-03-31", ids25, () => {}, (err) => errors.push(err));
    fs.listeners[1].error("denied");
    expect(fs.notified).toEqual(["subscribeSchedules"]);
    expect(errors).toEqual(["denied"]);
    stop();
    expect(fs.listeners.map((listener) => listener.closed)).toEqual([true, true, true]);
  });
});

describe("홈 근무 구독 — 축 선택(subscribeSchedulesByDateRangeForUser)", () => {
  const range = [w("date", ">=", "2026-03-02"), w("date", "<=", "2026-03-09"), o("date"), o("startTime")];

  it.each([[WORKER], [COACH_WORKER]])("$uid: 본인 workerId 축 + 담당 대상자 9명씩", (who) => {
    subscribeSchedulesByDateRangeForUser("2026-03-02", "2026-03-09", who, ids25, () => {});
    expect(queriesOf(fs.listeners)).toEqual(CHUNKS.map((chunk) => ({
      name: "schedules",
      constraints: [w("workerId", "==", who.uid), w("clientId", "in", chunk), ...range],
    })));
  });

  it("지원인력의 담당 대상자가 없으면(null 포함) 구독하지 않는다", () => {
    const received: unknown[][] = [];
    subscribeSchedulesByDateRangeForUser("2026-03-02", "2026-03-09", WORKER, null, (rows) => received.push(rows));
    subscribeSchedulesByDateRangeForUser("2026-03-02", "2026-03-09", WORKER, [], (rows) => received.push(rows));
    expect(fs.listeners).toEqual([]);
    expect(received).toEqual([[], []]);
  });

  it("신호를 못 읽는 역할(주거코치)은 workerId 축 없이 대상자 축만", () => {
    subscribeSchedulesByDateRangeForUser("2026-03-02", "2026-03-09", COACH, ids25, () => {});
    expect(queriesOf(fs.listeners)).toEqual(CHUNKS.map((chunk) => ({ name: "schedules", constraints: [w("clientId", "in", chunk), ...range] })));
  });

  it("지원인력 구독 실패도 알리고 onError를 부른다", () => {
    const errors: unknown[] = [];
    subscribeSchedulesByDateRangeForUser("2026-03-02", "2026-03-09", WORKER, ["c1"], () => {}, (err) => errors.push(err));
    fs.listeners[0].error("denied");
    expect(fs.notified).toEqual(["subscribeSchedules"]);
    expect(errors).toEqual(["denied"]);
  });
});

describe("할 일 구독", () => {
  const month = [w("date", ">=", "2026-03-01"), w("date", "<=", "2026-03-31"), o("date")];

  it("사회복지사: 대상자 9명씩 + 센터 공통(clientId == null) 1개", () => {
    subscribeTodosByMonthForUser(2026, 3, STAFF, ids25, () => {});
    expect(queriesOf(fs.listeners)).toEqual([
      ...CHUNKS.map((chunk) => ({ name: "todos", constraints: [w("clientId", "in", chunk), ...month] })),
      { name: "todos", constraints: [w("clientId", "==", null), ...month] },
    ]);
  });

  it("지원인력: visibleToWorkers == true를 함께 걸고 센터 공통은 없다", () => {
    subscribeTodosByMonthForUser(2026, 3, WORKER, ids25, () => {});
    expect(queriesOf(fs.listeners)).toEqual(CHUNKS.map((chunk) => ({
      name: "todos",
      constraints: [w("clientId", "in", chunk), w("visibleToWorkers", "==", true), ...month],
    })));
  });

  it("대상자가 없으면: 지원인력은 구독 없이 빈 목록, 사회복지사는 센터 공통만", () => {
    const received: unknown[][] = [];
    subscribeTodosByMonthForUser(2026, 3, WORKER, [], (rows) => received.push(rows));
    expect(fs.listeners).toEqual([]);
    expect(received).toEqual([[]]);
    subscribeTodosByMonthForUser(2026, 3, STAFF, [], () => {});
    expect(queriesOf(fs.listeners)).toEqual([{ name: "todos", constraints: [w("clientId", "==", null), ...month] }]);
  });

  it("청크와 센터 공통을 합쳐 날짜·시각으로 정렬하고, 실패는 알리고 onError", () => {
    const received: string[][] = [];
    const errors: unknown[] = [];
    subscribeTodosByDateRangeForUser("2026-03-01", "2026-03-31", STAFF, ["c1"], (rows) => received.push(rows.map((row) => row.id)), (err) => errors.push(err));
    expect(fs.listeners).toHaveLength(2);
    fs.listeners[1].next({ docs: [doc("center", { date: "2026-03-02" })] });
    fs.listeners[0].next({ docs: [doc("b", { date: "2026-03-02", startTime: "10:00" }), doc("a", { date: "2026-03-01" })] });
    expect(received).toEqual([["center"], ["a", "center", "b"]]);
    fs.listeners[1].error("denied");
    expect(fs.notified).toEqual(["subscribeTodos"]);
    expect(errors).toEqual(["denied"]);
  });

  it("무스코프 홈(관리자)은 기간 쿼리 1개, 주거코치는 구독하지 않는다", () => {
    subscribeTodosByDateRangeForUser("2026-03-01", "2026-03-31", ADMIN, null, () => {});
    expect(queriesOf(fs.listeners)).toEqual([{ name: "todos", constraints: month }]);
    subscribeTodosByDateRangeForUser("2026-03-01", "2026-03-31", COACH, ["c1"], () => {});
    expect(fs.listeners).toHaveLength(1);
  });
});

describe("패턴 구독 — 사회복지사는 담당 대상자 9명씩", () => {
  it("전체·활성 모두 같은 청크, 활성은 isActive == true를 더한다", () => {
    subscribePatterns(() => {}, { role: "staff", assignedClients: ids25 });
    subscribeActivePatterns(() => {}, { role: "staff", assignedClients: ids25 });
    expect(queriesOf(fs.listeners)).toEqual([
      ...CHUNKS.map((chunk) => ({ name: "patterns", constraints: [w("clientId", "in", chunk)] })),
      ...CHUNKS.map((chunk) => ({ name: "patterns", constraints: [w("clientId", "in", chunk), w("isActive", "==", true)] })),
    ]);
  });

  it("정렬하지 않고 먼저 도착한 청크 순서로 잇는다. 실패는 알리기만 한다", () => {
    const received: string[][] = [];
    subscribePatterns((rows) => received.push(rows.map((row) => row.id)), { role: "staff", assignedClients: ids25 });
    fs.listeners[2].next({ docs: [doc("z", {})] });
    fs.listeners[0].next({ docs: [doc("a", {})] });
    fs.listeners[2].next({ docs: [doc("y", {})] });
    expect(received).toEqual([["z"], ["z", "a"], ["y", "a"]]);
    fs.listeners[0].error("denied");
    expect(fs.notified).toEqual(["subscribePatterns"]);
  });

  it("담당 대상자가 없으면 리스너 없이 빈 목록", () => {
    const received: unknown[][] = [];
    subscribeActivePatterns((rows) => received.push(rows), { role: "staff", assignedClients: [] });
    expect(fs.listeners).toEqual([]);
    expect(received).toEqual([[]]);
  });
});

describe("근무 일회성 조회 — 청크 getDocs", () => {
  const range = [w("date", ">=", "2026-03-01"), w("date", "<=", "2026-03-03"), o("date")];

  it("지원인력: workerId 축 + 담당 대상자 9명씩, serverOnly면 서버에서", async () => {
    await fetchSchedulesByDateRangeForUser("2026-03-01", "2026-03-03", WORKER, ids25, true);
    expect(fs.reads).toEqual(CHUNKS.map((chunk) => ({
      q: { name: "schedules", constraints: [w("workerId", "==", "w1"), w("clientId", "in", chunk), ...range] },
      server: true,
    })));
  });

  it("사회복지사: 대상자 축만 9명씩(workerId 축 없음)", async () => {
    await fetchSchedulesByDateRangeForUser("2026-03-01", "2026-03-03", STAFF, ids25);
    expect(fs.reads).toEqual(CHUNKS.map((chunk) => ({ q: { name: "schedules", constraints: [w("clientId", "in", chunk), ...range] }, server: false })));
  });

  it("관리자 검증 조회: 대상자 1명 축 + 근무자 축 9명씩(공백 근무자 제외)", async () => {
    const workers = Array.from({ length: 12 }, (_, index) => `w${index}`);
    await fetchSchedulesForMutationScope({ date: "2026-03-02", clientId: "c1", workerIds: [...workers, "", "w0"] }, ADMIN, null);
    expect(fs.reads.map((read) => read.q)).toEqual([
      { name: "schedules", constraints: [w("clientId", "in", ["c1"]), ...range] },
      { name: "schedules", constraints: [w("workerId", "in", workers.slice(0, 9)), ...range] },
      { name: "schedules", constraints: [w("workerId", "in", workers.slice(9)), ...range] },
    ]);
  });

  it("주거코치 근무: 코치 9명씩(중복 제거), 빈 목록이면 조회 없음", async () => {
    await fetchHouseCoachShiftsForCoaches([], "2026-03-01", "2026-03-07");
    expect(fs.reads).toEqual([]);
    const coaches = Array.from({ length: 11 }, (_, index) => `h${index}`);
    await fetchHouseCoachShiftsForCoaches([...coaches, "h0"], "2026-03-01", "2026-03-07");
    const shiftRange = [w("date", ">=", "2026-03-01"), w("date", "<=", "2026-03-07")];
    expect(fs.reads.map((read) => read.q)).toEqual([
      { name: "houseCoachShifts", constraints: [w("coachId", "in", coaches.slice(0, 9)), ...shiftRange] },
      { name: "houseCoachShifts", constraints: [w("coachId", "in", coaches.slice(9)), ...shiftRange] },
    ]);
  });
});
