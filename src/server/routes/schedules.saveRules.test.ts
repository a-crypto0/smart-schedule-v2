// src/server/routes/schedules.saveRules.test.ts
// 근무 저장(POST /api/schedules)이 항목마다 하는 판정의 특성 테스트 — 실제 라우트로 돌려 오류 코드·순서와 저장 결과를 고정한다.
//
// 판정: 대상자 활성 → 인력(존재·역할·활성·담당) → staff 담당 → 인력 축 겹침(겸직 주거코치 근무 포함) → 대상자 축 겹침
// (2인 동시 지원·정원) → 일일 한도(방문형 근무자 축·기관형 대상자 축, 시니어만 하드) → 돌봄코치 연간 한도.
// 3-2(B1 3-A)에서 이 판정을 domain 함수 하나(`domain/schedule/scheduleWriteCheck.ts`)로 옮기기 **전에** 썼다 — 옮긴 뒤에도
// 표와 지문이 그대로다. 규칙을 의도해서 바꾸면 표에 읽을 수 있는 줄을 먼저 더하고, 실패 메시지의 새 지문으로 바꾼다.
// DB는 메모리 가짜(트랜잭션 함수가 끝까지 돌았을 때만 커밋)이고, 계산·판정·재배분·캐시 계획은 전부 실제 코드다.
// 에뮬레이터로 도는 같은 라우트 테스트는 `tests/integration/schedules.route.test.ts`.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { calcWork } from "@/domain/schedule/workCalculation";

type Ref = { id: string; path: string };
type Where = [field: string, op: string, value: unknown];
type Query = { collection: string; wheres: Where[] };
type Write = { kind: "set" | "update" | "delete"; path: string; data?: Record<string, unknown>; merge?: boolean };

const mocks = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  committed: [] as Array<{ kind: "set" | "update" | "delete"; path: string; data?: Record<string, unknown>; merge?: boolean }>,
  autoId: 0,
}));

vi.mock("@/server/firebase/admin", () => {
  const matches = (data: Record<string, unknown>, [field, op, value]: Where): boolean => {
    const actual = data[field];
    if (op === "in") return (value as unknown[]).includes(actual);
    if (op === "==") return actual === value;
    if (op === ">=") return typeof actual === "string" && actual >= String(value);
    if (op === "<=") return typeof actual === "string" && actual <= String(value);
    throw new Error(`unsupported op ${op}`);
  };
  const makeQuery = (collection: string, wheres: Where[]): Query & { where: (...w: Where) => unknown } => ({
    collection,
    wheres,
    where: (...w: Where) => makeQuery(collection, [...wheres, w]),
  });
  return {
    requireScheduleEditor: async (authorization: string | null) => (
      authorization === "Bearer staff-1"
        ? { uid: "staff-1", name: "사회복지사", role: "staff" }
        : { uid: "admin-1", name: "관리자", role: "admin" }
    ),
    getAdminDb: () => ({
      collection: (name: string) => ({
        doc: (id?: string) => {
          const docId = id ?? `auto-${++mocks.autoId}`;
          return { id: docId, path: `${name}/${docId}` };
        },
        where: (...w: Where) => makeQuery(name, [w]),
      }),
      runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        const staged: Write[] = [];
        const transaction = {
          getAll: async (...refs: Ref[]) => refs.map((ref) => {
            const data = mocks.docs.get(ref.path);
            return { id: ref.id, exists: data !== undefined, data: () => data };
          }),
          get: async (query: Query) => ({
            docs: [...mocks.docs.entries()]
              .filter(([path]) => path.startsWith(`${query.collection}/`))
              .filter(([, data]) => query.wheres.every((w) => matches(data, w)))
              .map(([path, data]) => ({ id: path.slice(query.collection.length + 1), data: () => data })),
          }),
          set: (ref: Ref, data: Record<string, unknown>, options?: { merge?: boolean }) => {
            staged.push({ kind: "set", path: ref.path, data, ...(options?.merge && { merge: true }) });
          },
          update: (ref: Ref, data: Record<string, unknown>) => { staged.push({ kind: "update", path: ref.path, data }); },
          delete: (ref: Ref) => { staged.push({ kind: "delete", path: ref.path }); },
        };
        const result = await fn(transaction);
        // 함수가 던지면 여기까지 오지 않는다 — 스테이징한 쓰기는 버려진다(원자성).
        mocks.committed.push(...staged);
        return result;
      },
    }),
  };
});
vi.mock("@/server/security/rateLimit", () => ({ consumeMutationRateLimit: async () => {} }));

import { POST } from "./schedules";

// ── 세계(대상자·인력·공휴일·겸직 주거코치 근무) ─────────────────────────────

const HOLIDAYS = new Set(["2027-01-01"]);
const STAMP = { note: "", createdBy: "admin-1", updatedBy: "admin-1", createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z" };

function seedClient(id: string, over: Record<string, unknown> = {}) {
  mocks.docs.set(`clients/${id}`, {
    name: `대상자-${id}`, assignedStaffIds: [], isActive: true, createdAt: STAMP.createdAt, ...over,
  });
}

function seedUser(id: string, roles: string[], over: Record<string, unknown> = {}) {
  mocks.docs.set(`users/${id}`, {
    name: `인력-${id}`, role: roles[0], roles, isActive: true, createdAt: STAMP.createdAt, ...over,
  });
}

/**
 * c1: 자정 분할·연간 10h · c2: 기본(240h) · c3: staff-1 담당 아님·연간 3h · c4: 연간 한도 형식 오류 · c5: 비활성 · c9: 문서 없음.
 * w1~w3: 지원인력 · w4: 비활성 · w5: 주거코치만 · w6: 주거코치+지원인력(겸직) · w9: 문서 없음 · vacant: 공백.
 */
function seedWorld() {
  mocks.docs.clear();
  mocks.committed.length = 0;
  mocks.autoId = 0;
  seedClient("c1", { assignedStaffIds: ["w1", "w2", "w3", "w4", "w5", "w6", "staff-1"], splitBonusAtMidnight: true, 돌봄코치AnnualLimit: 10 });
  seedClient("c2", { assignedStaffIds: ["w1", "w2", "w3", "w6", "staff-1"] });
  seedClient("c3", { assignedStaffIds: ["w1", "w2", "w3"], 돌봄코치AnnualLimit: 3 });
  seedClient("c4", { assignedStaffIds: ["w1", "w2", "staff-1"], 돌봄코치AnnualLimit: "제한 없음" });
  seedClient("c5", { assignedStaffIds: ["w1", "staff-1"], isActive: false });
  for (const id of ["w1", "w2", "w3"]) seedUser(id, ["worker"]);
  seedUser("w4", ["worker"], { isActive: false });
  seedUser("w5", ["coach"]);
  seedUser("w6", ["coach", "worker"]);
  mocks.docs.set("holidayIndex/2026", { year: "2026", dates: {}, complete: true });
  mocks.docs.set("holidayIndex/2027", { year: "2027", dates: { "2027-01-01": "신정" }, complete: true });
  mocks.docs.set("houseCoachShifts/hs-work", {
    coachId: "w6", date: "2026-12-31", startTime: "08:00", endTime: "12:00", isOvernightEnd: false, ...STAMP,
  });
  mocks.docs.set("houseCoachShifts/hs-leave", {
    coachId: "w6", date: "2027-01-01", dayType: "annualLeave", startTime: "00:00", endTime: "00:00", isOvernightEnd: false, ...STAMP,
  });
}

interface Shift {
  clientId: string;
  workerId: string;
  service: string;
  date: string;
  startTime: string;
  endTime: string;
  isOvernightEnd?: boolean;
  pairSupport?: boolean;
}

/** 저장돼 있는 근무 — hours·bonusHours는 서버가 저장했을 값(계산식 그대로). */
function seedSchedule(id: string, shift: Shift) {
  const client = mocks.docs.get(`clients/${shift.clientId}`);
  const split = client?.splitBonusAtMidnight === true;
  const work = calcWork({
    date: shift.date, startTime: shift.startTime, endTime: shift.endTime, service: shift.service,
    isOvernightEnd: shift.isOvernightEnd ?? false, splitBonusAtMidnight: split,
  }, new Set(HOLIDAYS));
  const { isOvernightEnd, pairSupport, ...rest } = shift;
  mocks.docs.set(`schedules/${id}`, {
    ...rest,
    ...(isOvernightEnd && { isOvernightEnd: true }),
    ...(pairSupport && { pairSupport: true }),
    clientName: `대상자-${shift.clientId}`,
    workerName: shift.workerId === "vacant" ? "공백" : `인력-${shift.workerId}`,
    hours: work.effectiveHours,
    ...(work.bonusHours > 0 && { bonusHours: work.bonusHours }),
    ...(split && { splitBonusAtMidnight: true }),
    ...STAMP,
  });
}

function item(shift: Shift & { id?: string }) {
  return { note: "", ...shift };
}

async function post(items: unknown[], editor: "admin" | "staff" = "admin") {
  const response = await POST(new NextRequest("https://example.test/api/schedules", {
    method: "POST",
    headers: { Authorization: editor === "staff" ? "Bearer staff-1" : "Bearer admin-1", "Content-Type": "application/json" },
    body: JSON.stringify({ items }),
  }));
  return { status: response.status, body: await response.json() as { success?: boolean; error?: string; affectedMonths?: string[] } };
}

function savedSchedules(): Array<Record<string, unknown>> {
  return mocks.committed
    .filter((write) => write.kind === "set" && write.path.startsWith("schedules/"))
    .map((write) => write.data ?? {});
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-18T00:00:00.000Z"));
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(() => seedWorld());

// ── 읽을 수 있는 표 ─────────────────────────────────────────────────────────

const base = { clientId: "c1", workerId: "w1", service: "활동지원", date: "2026-12-30", startTime: "09:00", endTime: "11:00" };

interface Case {
  name: string;
  existing?: Array<[string, Shift]>;
  items: Array<Shift & { id?: string }>;
  editor?: "admin" | "staff";
  status: number;
  error?: string;
  /** 성공일 때 저장 문서에서 볼 필드(항목 순서) */
  saved?: Array<Record<string, unknown>>;
}

const CASES: Case[] = [
  { name: "정상 저장", items: [base], status: 200, saved: [{ workerName: "인력-w1", hours: 2 }] },
  // 대상자
  { name: "비활성 대상자", items: [{ ...base, clientId: "c5" }], status: 409, error: "inactive-client" },
  { name: "대상자 문서 없음", items: [{ ...base, clientId: "c9" }], status: 409, error: "inactive-client" },
  { name: "대상자가 겹침보다 먼저", existing: [["e1", base]], items: [{ ...base, clientId: "c5", startTime: "10:00", endTime: "12:00" }],
    status: 409, error: "inactive-client" },
  // 인력
  { name: "인력 문서 없음", items: [{ ...base, workerId: "w9" }], status: 400, error: "invalid-assignment" },
  { name: "지원인력 역할이 없음(주거코치만)", items: [{ ...base, workerId: "w5" }], status: 400, error: "invalid-assignment" },
  { name: "비활성 인력", items: [{ ...base, workerId: "w4" }], status: 400, error: "invalid-assignment" },
  { name: "대상자의 담당 인력이 아님", items: [{ ...base, clientId: "c4", workerId: "w3" }], status: 400, error: "invalid-assignment" },
  { name: "공백은 인력 검사를 건너뛴다", items: [{ ...base, workerId: "vacant" }], status: 200, saved: [{ workerName: "공백" }] },
  // staff 담당
  { name: "staff — 담당 아닌 대상자", editor: "staff", items: [{ ...base, clientId: "c3" }], status: 403, error: "unassigned-client" },
  { name: "staff — 담당 대상자로 옮겨도 원래 대상자가 담당 밖", editor: "staff",
    existing: [["e3", { ...base, clientId: "c3" }]], items: [{ ...base, id: "e3" }], status: 403, error: "unassigned-client" },
  { name: "staff — 인력 검사가 담당 검사보다 먼저", editor: "staff", items: [{ ...base, clientId: "c3", workerId: "w4" }], status: 400, error: "invalid-assignment" },
  { name: "staff — 담당 대상자는 저장", editor: "staff", items: [base], status: 200 },
  // 인력 축 겹침
  { name: "같은 인력 겹침", existing: [["e1", base]], items: [{ ...base, clientId: "c2", startTime: "10:00", endTime: "12:00" }],
    status: 409, error: "schedule-overlap" },
  { name: "겸직 — 주거코치 근무와 겹침", items: [{ ...base, workerId: "w6", date: "2026-12-31", startTime: "11:00", endTime: "13:00" }], status: 409, error: "schedule-overlap" },
  { name: "겸직 — 연차 표시는 겹침이 아니다", items: [{ ...base, workerId: "w6", date: "2026-12-31", startTime: "22:00", endTime: "02:00", isOvernightEnd: true }],
    status: 200 },
  { name: "자정 넘김 — 전날 야간과 다음날 새벽", existing: [["e1", { ...base, startTime: "22:00", endTime: "02:00", isOvernightEnd: true }]],
    items: [{ ...base, clientId: "c2", date: "2026-12-31", startTime: "01:00", endTime: "03:00" }], status: 409, error: "schedule-overlap" },
  { name: "공백끼리는 인력 축에서 겹쳐도 된다", existing: [["e1", { ...base, workerId: "vacant" }]], items: [{ ...base, workerId: "vacant", clientId: "c2" }],
    status: 200 },
  // 대상자 축 겹침 · 2인 동시 지원
  { name: "같은 대상자 — 다른 인력도 겹침", existing: [["e1", base]], items: [{ ...base, workerId: "w2", startTime: "10:00", endTime: "12:00" }],
    status: 409, error: "schedule-overlap" },
  { name: "공백도 대상자 축은 본다", existing: [["e1", { ...base, workerId: "vacant" }]],
    items: [{ ...base, workerId: "vacant", startTime: "10:00", endTime: "12:00" }], status: 409, error: "schedule-overlap" },
  { name: "2인 지원 — 짝 둘 다 표시", existing: [["e1", { ...base, pairSupport: true }]], items: [{ ...base, workerId: "w2", pairSupport: true }],
    status: 200, saved: [{ pairSupport: true }] },
  { name: "2인 지원 — 한쪽만 표시면 겹침", existing: [["e1", base]], items: [{ ...base, workerId: "w2", pairSupport: true }],
    status: 409, error: "schedule-overlap" },
  { name: "2인 지원 — 같은 순간 3명째는 정원 초과", existing: [["e1", { ...base, pairSupport: true }], ["e2", { ...base, workerId: "w2", pairSupport: true }]],
    items: [{ ...base, workerId: "w3", startTime: "10:00", endTime: "12:00", pairSupport: true }],
    status: 409, error: "pair-support-capacity-exceeded" },
  { name: "2인 지원 — 교대(10–12 · 10–11 · 11–12)는 2명", existing: [["e1", { ...base, startTime: "10:00", endTime: "12:00", pairSupport: true }],
    ["e2", { ...base, workerId: "w2", startTime: "10:00", endTime: "11:00", pairSupport: true }]],
    items: [{ ...base, workerId: "w3", startTime: "11:00", endTime: "12:00", pairSupport: true }], status: 200 },
  { name: "2인 지원 — 인력 축이 정원보다 먼저", existing: [["e1", { ...base, pairSupport: true }], ["e2", { ...base, workerId: "w2", pairSupport: true }],
    ["e3", { ...base, workerId: "w3", clientId: "c2" }]], items: [{ ...base, workerId: "w3", pairSupport: true }],
    status: 409, error: "schedule-overlap" },
  // 같은 요청의 앞 항목
  { name: "같은 요청 — 짝 표시를 먼저 보내면 허용", existing: [["e1", base]],
    items: [{ ...base, id: "e1", pairSupport: true }, { ...base, workerId: "w2", pairSupport: true }],
    status: 200, saved: [{ pairSupport: true }, { pairSupport: true }] },
  { name: "같은 요청 — 새 근무를 먼저 보내면 겹침", existing: [["e1", base]],
    items: [{ ...base, workerId: "w2", pairSupport: true }, { ...base, id: "e1", pairSupport: true }], status: 409, error: "schedule-overlap" },
  { name: "같은 요청 — 앞 항목과 겹침", items: [base, { ...base, clientId: "c2", startTime: "10:00", endTime: "12:00" }],
    status: 409, error: "schedule-overlap" },
  { name: "같은 요청 — 옮기는 근무보다 먼저 보낸 새 근무는 옛 자리와 겹친다", existing: [["e1", base]],
    items: [{ ...base, clientId: "c2" }, { ...base, id: "e1", startTime: "13:00", endTime: "15:00" }], status: 409, error: "schedule-overlap" },
  { name: "같은 요청 — 옮기는 근무를 먼저 보내면 허용", existing: [["e1", base]],
    items: [{ ...base, id: "e1", startTime: "13:00", endTime: "15:00" }, { ...base, clientId: "c2" }], status: 200 },
  { name: "수정 — 자기 자신과는 겹치지 않는다", existing: [["e1", base]], items: [{ ...base, id: "e1", startTime: "10:00", endTime: "12:00" }], status: 200 },
  // 기관 서비스
  { name: "기관 서비스 — 한 인력이 여러 대상자를 동시에", existing: [["e1", { ...base, service: "데이케어", startTime: "09:00", endTime: "15:00" }]],
    items: [{ ...base, clientId: "c2", service: "데이케어", startTime: "09:00", endTime: "15:00" }], status: 200, saved: [{ hasWarning: undefined }] },
  { name: "기관 서비스 — 서비스가 다르면 겹침", existing: [["e1", { ...base, service: "데이케어", startTime: "09:00", endTime: "15:00" }]],
    items: [{ ...base, clientId: "c2", startTime: "10:00", endTime: "12:00" }], status: 409, error: "schedule-overlap" },
  { name: "기관 서비스 — 일일 한도는 대상자 축(경고)", existing: [["e1", { ...base, service: "데이케어", startTime: "08:00", endTime: "14:00" }]],
    items: [{ ...base, workerId: "w2", service: "데이케어", startTime: "14:00", endTime: "17:00" }], status: 200, saved: [{ hasWarning: true }] },
  // 일일 한도
  { name: "방문형 — 일일 한도는 근무자 축(경고)", existing: [["e1", { ...base, startTime: "00:00", endTime: "10:00" }]],
    items: [{ ...base, clientId: "c2", startTime: "13:00", endTime: "16:00" }], status: 200, saved: [{ hasWarning: true }] },
  { name: "방문형 — 다른 근무자는 합산하지 않는다", existing: [["e1", { ...base, startTime: "00:00", endTime: "10:00" }]],
    items: [{ ...base, workerId: "w2", startTime: "13:00", endTime: "16:00" }], status: 200, saved: [{ hasWarning: undefined }] },
  { name: "시니어 — 일일 3시간은 저장을 막는다", existing: [["e1", { ...base, service: "시니어" }]],
    items: [{ ...base, clientId: "c2", service: "시니어", startTime: "13:00", endTime: "15:00" }], status: 409, error: "daily-limit-exceeded" },
  { name: "시니어 — 겹침이 일일 한도보다 먼저", existing: [["e1", { ...base, service: "시니어" }]],
    items: [{ ...base, service: "시니어", startTime: "10:00", endTime: "12:00" }], status: 409, error: "schedule-overlap" },
  { name: "공백은 일일 한도를 건너뛴다", existing: [["e1", { ...base, workerId: "vacant", service: "시니어" }]],
    items: [{ ...base, workerId: "vacant", clientId: "c2", service: "시니어", startTime: "13:00", endTime: "15:00" }], status: 200 },
  // 돌봄코치 연간 한도
  { name: "돌봄코치 — 연간 한도 초과", existing: [["e1", { ...base, clientId: "c3", service: "돌봄코치", date: "2026-12-29" }]],
    items: [{ ...base, clientId: "c3", workerId: "w2", service: "돌봄코치" }], status: 409, error: "annual-limit-exceeded" },
  { name: "돌봄코치 — 연말 야간은 해마다 귀속분으로(익년이 넘친다)", existing: [["e1", { ...base, clientId: "c3", service: "돌봄코치", date: "2027-01-02" }]],
    items: [{ ...base, clientId: "c3", workerId: "w2", service: "돌봄코치", date: "2026-12-31", startTime: "22:00", endTime: "02:00", isOvernightEnd: true }],
    status: 409, error: "annual-limit-exceeded" },
  { name: "돌봄코치 — 연말 야간, 두 해 모두 남으면 저장",
    existing: [["e1", { ...base, clientId: "c3", service: "돌봄코치", date: "2027-01-02", startTime: "09:00", endTime: "10:00" }]],
    items: [{ ...base, clientId: "c3", workerId: "w2", service: "돌봄코치", date: "2026-12-31", startTime: "22:00", endTime: "02:00", isOvernightEnd: true }],
    status: 200 },
  { name: "돌봄코치 — 연간 한도 형식 오류", items: [{ ...base, clientId: "c4", service: "돌봄코치" }], status: 400, error: "invalid-client-limit" },
  { name: "돌봄코치 아닌 서비스는 연간 한도 형식을 보지 않는다", items: [{ ...base, clientId: "c4" }], status: 200 },
  { name: "돌봄코치 — 같은 요청의 앞 항목까지 센다", items: [{ ...base, clientId: "c3", service: "돌봄코치", date: "2026-12-29" },
    { ...base, clientId: "c3", workerId: "w2", service: "돌봄코치" }], status: 409, error: "annual-limit-exceeded" },
  { name: "돌봄코치 — 고치는 근무는 풀에서 뺀다", existing: [["e1", { ...base, clientId: "c3", service: "돌봄코치", date: "2026-12-29" }]],
    items: [{ ...base, id: "e1", clientId: "c3", service: "돌봄코치", date: "2026-12-29", endTime: "12:00" }], status: 200 },
  { name: "돌봄코치 — 고치는 근무는 요청 순서와 상관없이 처음부터 풀에서 빠진다",
    existing: [["e1", { ...base, clientId: "c3", service: "돌봄코치", date: "2026-12-29" }]],
    items: [
      { ...base, clientId: "c3", workerId: "w2", service: "돌봄코치" },
      { ...base, id: "e1", clientId: "c3", service: "돌봄코치", date: "2026-12-29", endTime: "10:00" },
    ],
    status: 200 },
];

describe("POST /api/schedules — 항목 판정의 오류 코드와 순서", () => {
  it.each(CASES.map((testCase) => [testCase.name, testCase] as const))("%s", async (_name, testCase) => {
    for (const [id, shift] of testCase.existing ?? []) seedSchedule(id, shift);

    const { status, body } = await post(testCase.items.map(item), testCase.editor);

    expect({ status, error: body.error }).toEqual({ status: testCase.status, error: testCase.error });
    if (status !== 200) {
      expect(mocks.committed).toEqual([]);
      return;
    }
    const saved = savedSchedules();
    expect(saved).toHaveLength(testCase.items.length);
    testCase.saved?.forEach((fields, index) => {
      for (const [key, value] of Object.entries(fields)) expect(saved[index][key], `${index}.${key}`).toEqual(value);
    });
  });
});

// ── 시드 고정 무작위 요청의 지문 ─────────────────────────────────────────────

/** 시드 고정 난수(mulberry32). */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** JSON 길이 + FNV-1a 32비트. */
function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${text.length}:${hash.toString(16).padStart(8, "0")}`;
}

const pick = <T,>(random: () => number, items: readonly T[]): T => items[Math.floor(random() * items.length)];

const DAYS = ["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"];
const SLOTS: Array<[string, string, boolean]> = [
  ["09:00", "11:00", false], ["10:00", "12:00", false], ["10:30", "11:30", false], ["11:00", "12:00", false],
  ["08:00", "14:00", false], ["13:00", "17:00", false], ["00:00", "10:00", false], ["01:00", "03:00", false],
  ["22:00", "02:00", true], ["23:00", "06:00", true], ["20:00", "08:00", true],
];
const PAIR_SERVICES = new Set(["활동지원", "자부담", "돌봄코치", "일용근로"]);

/**
 * 한 요청의 주제 — 갈래마다 표본이 모이게 근무 모양을 좁힌다.
 * mixed: 아무 모양(없는·비활성 대상자·인력 포함) · pair: 같은 대상자·같은 시간의 2인 지원
 * daily: 일일 한도(시니어 하드·기관형 대상자 축·방문형 근무자 축) · annual: 돌봄코치 연간 한도(연말 야간 포함)
 */
type Theme = "mixed" | "pair" | "daily" | "annual";

const THEMES: Record<Theme, { clients: string[]; workers: string[]; services: string[]; days: string[]; slots: typeof SLOTS; pair: number }> = {
  mixed: {
    clients: ["c1", "c1", "c2", "c2", "c3", "c3", "c4", "c5", "c9"],
    workers: ["w1", "w1", "w2", "w2", "w3", "w3", "w6", "w6", "vacant", "vacant", "w4", "w5", "w9"],
    services: ["활동지원", "활동지원", "자부담", "돌봄코치", "데이케어", "주간활동", "시니어", "일용근로", "방문요양"],
    days: DAYS,
    slots: SLOTS,
    pair: 0.3,
  },
  pair: {
    clients: ["c1", "c1", "c2"],
    workers: ["w1", "w2", "w3", "w6", "vacant"],
    services: ["활동지원", "활동지원", "자부담", "돌봄코치", "일용근로"],
    days: ["2026-12-31"],
    slots: SLOTS.slice(0, 4),
    pair: 0.85,
  },
  daily: {
    clients: ["c1", "c2"],
    workers: ["w1", "w1", "w2", "w2", "vacant"],
    services: ["시니어", "데이케어", "데이케어", "주간활동", "활동지원", "활동지원", "방문요양"],
    days: ["2026-12-30", "2026-12-31"],
    // 서로 이어지는 칸 — 겹치지 않고 하루 합이 한도를 넘게.
    slots: [["00:00", "06:00", false], ["06:00", "10:00", false], ["10:00", "14:00", false], ["14:00", "17:00", false], ["17:00", "20:00", false], ["20:00", "21:30", false]],
    pair: 0,
  },
  annual: {
    clients: ["c1", "c3", "c3", "c4"],
    workers: ["w1", "w2", "w3", "w6"],
    services: ["돌봄코치", "돌봄코치", "돌봄코치", "활동지원"],
    days: DAYS,
    slots: [...SLOTS.slice(4), ["09:00", "10:00", false], ["15:00", "16:30", false]],
    pair: 0.2,
  },
};

function randomShift(random: () => number, theme: Theme): Shift {
  const shape = THEMES[theme];
  const service = pick(random, shape.services);
  const [startTime, endTime, isOvernightEnd] = pick(random, shape.slots);
  return {
    clientId: pick(random, shape.clients),
    workerId: pick(random, shape.workers),
    service,
    date: pick(random, shape.days),
    startTime,
    endTime,
    ...(isOvernightEnd && { isOvernightEnd: true }),
    ...(PAIR_SERVICES.has(service) && random() < shape.pair && { pairSupport: true }),
  };
}

/** 응답과 커밋된 쓰기 전체 — 자동 id는 처음 나온 순서로 바꾼다(값이 아니라 같은 id인지가 의미다). */
function digestOutcome(status: number, body: unknown): string {
  const text = JSON.stringify({ status, body, writes: mocks.committed }, (_key, value) => {
    if (value && typeof value === "object" && typeof (value as { methodName?: unknown }).methodName === "string") {
      return { fieldValue: (value as { methodName: string }).methodName, operand: (value as { operand?: unknown }).operand };
    }
    return value;
  });
  const ids = new Map<string, string>();
  return text.replace(/auto-\d+/g, (id) => {
    if (!ids.has(id)) ids.set(id, `auto#${ids.size}`);
    return ids.get(id)!;
  });
}

describe("POST /api/schedules — 시드 고정 무작위 요청의 결과 지문", () => {
  it("400개 요청의 상태·오류 코드·커밋된 쓰기 전체", async () => {
    const random = seeded(20261118);
    const digests: string[] = [];
    const codes = new Map<string, number>();
    for (let round = 0; round < 400; round += 1) {
      seedWorld();
      const theme = pick(random, ["mixed", "mixed", "pair", "daily", "annual", "annual"] as const);
      const existingIds: string[] = [];
      const existingCount = 2 + Math.floor(random() * 6);
      for (let index = 0; index < existingCount; index += 1) {
        const shift = randomShift(random, theme);
        // 저장돼 있는 근무는 실제로 저장될 수 있던 모양만 — 활성 대상자·문서 있는 인력(또는 공백).
        if (!["c1", "c2", "c3", "c4"].includes(shift.clientId) || ["w4", "w5", "w9"].includes(shift.workerId)) continue;
        seedSchedule(`e${index}`, shift);
        existingIds.push(`e${index}`);
      }
      const updatable = [...existingIds];
      const items = Array.from({ length: 1 + Math.floor(random() * 4) }, () => {
        const shift = randomShift(random, theme);
        if (updatable.length > 0 && random() < 0.35) {
          const [id] = updatable.splice(Math.floor(random() * updatable.length), 1);
          return item({ ...shift, id });
        }
        return item(shift);
      });
      const editor = random() < 0.25 ? "staff" : "admin";

      const { status, body } = await post(items, editor);

      const code = status === 200 ? (savedSchedules().some((saved) => saved.hasWarning) ? "ok+warning" : "ok") : String(body.error);
      codes.set(code, (codes.get(code) ?? 0) + 1);
      digests.push(digestOutcome(status, body));
    }

    // 무작위가 판정의 모든 갈래를 지나는지(표본이 한쪽으로 쏠리면 지문이 아무것도 지키지 못한다).
    for (const code of [
      "ok", "ok+warning", "inactive-client", "invalid-assignment", "unassigned-client", "schedule-overlap",
      "pair-support-capacity-exceeded", "daily-limit-exceeded", "annual-limit-exceeded", "invalid-client-limit",
    ]) {
      expect(codes.get(code) ?? 0, code).toBeGreaterThanOrEqual(3);
    }
    expect(Object.fromEntries([...codes].sort())).toMatchInlineSnapshot(`
      {
        "annual-limit-exceeded": 29,
        "daily-limit-exceeded": 12,
        "inactive-client": 47,
        "invalid-assignment": 93,
        "invalid-client-limit": 10,
        "ok": 71,
        "ok+warning": 5,
        "pair-support-capacity-exceeded": 14,
        "schedule-overlap": 96,
        "unassigned-client": 23,
      }
    `);
    expect(fingerprint(digests.join("\n"))).toBe("267611:985aaadf");
  });
});
