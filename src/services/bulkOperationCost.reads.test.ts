// src/services/bulkOperationCost.reads.test.ts
// 일괄 작업 예상 건수(`domain/schedule/bulkOperationCost.ts`)가 **패널이 실제로 내는 검증 조회**의 읽기와 ±20% 안인지
// 대조한다(종합분석 B4 §8 2차 확인 — "일괄 안내의 예상 건수가 실측과 ±20% 안"). 지난달 원본은 대상자-월 서버 캐시로 받으므로
// (3-4 3-a) 서비스가 낸 by-clients 요청으로 서버 읽기를 센다. 에뮬레이터 대신 Firestore를
// 메모리 데이터 위에서 흉내 내고, 쿼리마다 돌려준 문서 수(0건이면 1)를 Firestore 과금 규칙대로 센다.
// 호출 인자는 MonthCopyPanel.tsx(원본 → 검증)·PatternApplyPanel.tsx(검증)와 같다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Schedule } from "@/types";
import {
  CLIENT_MONTH_CACHE_HIT_READS,
  estimateBulkValidationReads,
  prefersWholeRange as domainPrefersWholeRange,
  type BulkValidationReadInput,
} from "@/domain/schedule/bulkOperationCost";

interface Constraint { kind: string; field?: string; op?: string; value?: unknown }

const store = vi.hoisted(() => ({
  docs: [] as Array<Record<string, unknown> & { id: string }>, reads: 0, queries: 0,
  /** 지난달 원본의 by-clients 요청 — 요청 수와 요청한 대상자(서버 읽기는 캐시가 맞을 때 `clientMonthSnapshotReads` 식). */
  byClients: [] as string[][],
}));

vi.mock("@/lib/firebase", () => ({ auth: { currentUser: null } }));
vi.mock("@/lib/firestore", () => ({ db: {} }));

function matches(doc: Record<string, unknown>, constraint: Constraint): boolean {
  if (constraint.kind !== "where") return true;
  const value = doc[constraint.field as string];
  switch (constraint.op) {
    case "==": return value === constraint.value;
    case "in": return (constraint.value as unknown[]).includes(value);
    case ">=": return String(value) >= String(constraint.value);
    case "<=": return String(value) <= String(constraint.value);
    default: throw new Error(`unsupported op ${constraint.op}`);
  }
}

vi.mock("firebase/firestore", () => {
  const run = async (q: { constraints: Constraint[] }) => {
    const found = store.docs.filter((doc) => q.constraints.every((constraint) => matches(doc, constraint)));
    store.queries += 1;
    // Firestore 과금: 돌려준 문서 수, 0건이어도 1.
    store.reads += Math.max(1, found.length);
    return { docs: found.map((doc) => ({ id: doc.id, data: () => doc })) };
  };
  return {
    collection: vi.fn((_db, name: string) => ({ name })),
    query: vi.fn((_ref, ...constraints: Constraint[]) => ({ constraints })),
    where: vi.fn((field: string, op: string, value: unknown) => ({ kind: "where", field, op, value })),
    orderBy: vi.fn((field: string) => ({ kind: "orderBy", field })),
    onSnapshot: vi.fn(),
    getDocs: vi.fn(run),
    getDocsFromServer: vi.fn(run),
  };
});

// 지난달 원본은 대상자-월 서버 캐시(by-clients)로 받는다(B4-001) — 서버처럼 30명씩, 대상자마다 그 달 ±1일 근무를 돌려준다.
vi.mock("./client-month-schedules.service", () => ({
  fetchClientMonths: async (_year: number, _month: number, clientIds: string[]) => {
    const chunks = Array.from({ length: Math.ceil(clientIds.length / 30) }, (_, index) => clientIds.slice(index * 30, index * 30 + 30));
    store.byClients.push(...chunks);
    return chunks.map((ids) => ({
      clientIds: ids,
      schedules: store.docs.filter((doc) => ids.includes(String(doc.clientId)) && String(doc.date) >= "2026-09-30" && String(doc.date) <= "2026-11-01"),
    }));
  },
}));

import {
  fetchClientMonthSchedulesOnce,
  fetchSchedulesByDateRangeForUser,
  fetchSchedulesForMonthValidation,
  prefersWholeRange as servicePrefersWholeRange,
} from "./schedule-queries.service";

const ADMIN = { uid: "admin-1", role: "admin", roles: ["admin"] } as AppUser;
const STAFF = { uid: "staff-1", role: "staff", roles: ["staff"] } as AppUser;

const CLIENT_COUNT = 60;
const WORKER_COUNT = 45;
const clientId = (index: number) => `c${String(index).padStart(2, "0")}`;
const workerId = (index: number) => `w${String(index).padStart(2, "0")}`;

/**
 * 운영과 같은 모양의 센터 — 대상자마다 하루 1건(주 담당) + 사흘에 1건(보조 인력), 지원인력 일부는 대상자 2명을 맡는다
 * (대상자 1명 월 ≈40건, 지원인력 1명 월 ≈53건). 9/28 ~ 12/3이라 10·11월의 앞뒤 1일이 모두 들어 있다.
 */
function buildCenter(): Array<Record<string, unknown> & { id: string }> {
  const docs: Array<Record<string, unknown> & { id: string }> = [];
  const start = Date.UTC(2026, 8, 28);
  for (let day = 0; day <= 66; day += 1) {
    const date = new Date(start + day * 86_400_000).toISOString().slice(0, 10);
    for (let index = 0; index < CLIENT_COUNT; index += 1) {
      docs.push({ id: `${date}-${index}-a`, date, startTime: "09:00", clientId: clientId(index), workerId: workerId(index % WORKER_COUNT) });
      if ((day + index) % 3 === 0) {
        docs.push({ id: `${date}-${index}-b`, date, startTime: "14:00", clientId: clientId(index), workerId: workerId((index * 7 + 3) % WORKER_COUNT) });
      }
    }
  }
  return docs;
}

/** 센터 평균 — 화면이 아는 값(달력이 받은 이번 달 근무 ÷ 대상자)과 같은 종류의 숫자다. */
function centerAverages(month: string) {
  const inMonth = store.docs.filter((doc) => String(doc.date).startsWith(month)).length;
  return { perClientMonth: inMonth / CLIENT_COUNT, perWorkerMonth: inMonth / WORKER_COUNT };
}

const range = (count: number, offset = 0) => Array.from({ length: count }, (_, index) => clientId(index + offset));

/**
 * MonthCopyPanel의 조회 그대로 — 지난달 원본(고른 대상자 ∩ 스코프, 대상자-월 서버 캐시) → 대상 월 검증(원본의 근무자 축).
 * 원본의 읽기는 서버 몫이다 — 서비스가 낸 by-clients 요청(30명씩)과 대상자 수로 캐시가 맞을 때의 읽기를 센다. 예전 원본 쿼리
 * (`clientId in` × 그 달 — 브라우저 Firestore)의 읽기도 같은 범위로 세어 함께 낸다(`legacySource`).
 */
async function countMonthCopyReads(user: AppUser, selected: string[], scope: string[] | null) {
  store.reads = 0;
  store.byClients = [];
  const sourceScope = scope === null ? selected : selected.filter((id) => scope.includes(id));
  const source = await fetchClientMonthSchedulesOnce(2026, 10, sourceScope);
  expect(store.reads, "원본은 브라우저 Firestore를 읽지 않는다").toBe(0);
  const scoped = scope !== null;
  const sourceReads = store.byClients.reduce(
    (total, ids) => total + (scoped ? 1 : 2) + (scoped ? ids.length : 0) + ids.length * CLIENT_MONTH_CACHE_HIT_READS, 0);
  const workers = [...new Set(source.map((schedule) => schedule.workerId))];
  await fetchSchedulesForMonthValidation(2026, 11, user, scope, {
    clientIds: selected,
    workerIds: workers,
    totalClients: scope === null ? CLIENT_COUNT : scope.length,
  });
  const validation = store.reads;
  store.reads = 0;
  await fetchSchedulesByDateRangeForUser("2026-10-01", "2026-10-31", user, sourceScope);
  const legacySource = store.reads;
  return { source: sourceReads, validation, workers: workers.length, total: sourceReads + validation, legacySource };
}

/** PatternApplyPanel의 조회 그대로 — 패턴의 대상자·근무자 두 축으로 대상 월 검증. */
async function countPatternApplyReads(user: AppUser, clients: string[], workers: string[], scope: string[] | null) {
  store.reads = 0;
  await fetchSchedulesForMonthValidation(2026, 11, user, scope, {
    clientIds: clients,
    workerIds: workers,
    totalClients: scope === null ? CLIENT_COUNT : scope.length,
  });
  return store.reads;
}

function expectWithin(estimate: number, actual: number, tolerance = 0.2) {
  expect(actual).toBeGreaterThan(0);
  expect(Math.abs(estimate - actual) / actual, `estimate ${estimate} vs counted ${actual}`).toBeLessThanOrEqual(tolerance);
}

function estimate(input: Omit<BulkValidationReadInput, "perClientMonth" | "perWorkerMonth" | "daysInMonth">) {
  return estimateBulkValidationReads({ ...input, ...centerAverages("2026-11"), daysInMonth: 30 });
}

describe("일괄 작업 예상 읽기 — 패널 검증 조회 실측 대조(±20%)", () => {
  beforeEach(() => {
    store.docs = buildCenter();
    store.reads = 0;
  });

  it("검증 조회와 예상이 같은 '범위 1회' 판정 함수를 쓴다", () => {
    // 서비스가 판정을 따로 들고 있으면 안내하는 읽기와 실제 조회가 어긋난다.
    expect(servicePrefersWholeRange).toBe(domainPrefersWholeRange);
  });

  it("관리자 지난달 복사 — 대상자 10/60명(축 조회: 대상자 축 + 근무자 축)", async () => {
    const selected = range(10);
    const counted = await countMonthCopyReads(ADMIN, selected, null);
    expect(domainPrefersWholeRange({ clientIds: selected, totalClients: CLIENT_COUNT })).toBe(false);
    const predicted = estimate({
      kind: "monthCopy", scoped: false, clients: selected.length, workers: counted.workers, visibleClients: CLIENT_COUNT,
    });
    expectWithin(predicted.source, counted.source);
    expectWithin(predicted.validation, counted.validation);
    expectWithin(predicted.total, counted.total);
    // 원본: 예전 원본 쿼리(대상자 10명 × 10월 ≈44건) 대비 — 캐시가 맞으면 대상자당 4건 + 요청 2건.
    expect(counted.source).toBe(2 + 10 * 4);
    expect(counted.legacySource).toBeGreaterThan(400);
  });

  it("관리자 지난달 복사 — 대상자 30/60명(40% 이상이라 월 범위 1회)", async () => {
    const selected = range(30, 15);
    const counted = await countMonthCopyReads(ADMIN, selected, null);
    const predicted = estimate({
      kind: "monthCopy", scoped: false, clients: selected.length, workers: counted.workers, visibleClients: CLIENT_COUNT,
    });
    expectWithin(predicted.validation, counted.validation);
    expectWithin(predicted.total, counted.total);
  });

  it("사회복지사 지난달 복사 — 고른 8명, 검증은 스코프 20명 전체(rules 때문에 근무자 축을 걸지 않는다)", async () => {
    const scope = range(20, 30);
    const selected = scope.slice(0, 8);
    const counted = await countMonthCopyReads(STAFF, selected, scope);
    const predicted = estimate({
      kind: "monthCopy", scoped: true, clients: selected.length, workers: counted.workers, visibleClients: scope.length,
    });
    expectWithin(predicted.source, counted.source);
    expectWithin(predicted.validation, counted.validation);
    expectWithin(predicted.total, counted.total);
  });

  it("관리자 패턴 적용 — 패턴 대상자 12명·그 근무자 축", async () => {
    const clients = range(12, 40);
    const workers = [...new Set(store.docs
      .filter((doc) => clients.includes(String(doc.clientId)) && String(doc.date).startsWith("2026-10"))
      .map((doc) => String(doc.workerId)))];
    const counted = await countPatternApplyReads(ADMIN, clients, workers, null);
    const predicted = estimate({
      kind: "patternApply", scoped: false, clients: clients.length, workers: workers.length, visibleClients: CLIENT_COUNT,
    });
    expect(predicted.source).toBe(0);
    expectWithin(predicted.total, counted);
  });

  it("사회복지사 패턴 적용 — 스코프 15명 월 범위", async () => {
    const scope = range(15, 5);
    const counted = await countPatternApplyReads(STAFF, scope.slice(0, 6), [workerId(1)], scope);
    const predicted = estimate({
      kind: "patternApply", scoped: true, clients: 6, workers: 1, visibleClients: scope.length,
    });
    expectWithin(predicted.total, counted);
  });

  it("이달 채우기는 검증 조회를 내지 않는다(달력이 받은 근무를 쓴다) — 단가표만", () => {
    const predicted = estimate({
      kind: "voucherFill", scoped: false, clients: 10, workers: 10, visibleClients: CLIENT_COUNT, unitPriceDocs: 40,
    });
    expect(predicted).toMatchObject({ source: 0, validation: 0, reference: 40, total: 40 });
  });

  it("fixture 자체가 운영 모양이다 — 대상자 월 ≈40건, 지원인력 월 ≈53건", () => {
    const { perClientMonth, perWorkerMonth } = centerAverages("2026-11");
    expect(perClientMonth).toBeGreaterThan(35);
    expect(perClientMonth).toBeLessThan(45);
    expect(perWorkerMonth).toBeGreaterThan(perClientMonth);
    // 원본 근무의 모양 — 타입 확인용(근무 문서 필드가 서비스 매핑과 맞는다).
    const sample = store.docs[0] as unknown as Schedule;
    expect(sample.clientId).toBe(clientId(0));
  });
});
