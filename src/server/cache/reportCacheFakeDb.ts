// src/server/cache/reportCacheFakeDb.ts
// **테스트 전용** — 보고서 캐시(`reportCache.ts`·`monthlyUsageCache.ts`) 테스트가 함께 쓰는 가짜 Firestore.
// 앱 코드는 이 파일을 import하지 않는다. 두 캐시의 테스트를 한 파일에 두면 600줄 상한을 넘어 나눴고,
// "무엇을 읽었는가"(조회 범위·캐시 쓰기)를 기록하는 이 가짜는 두 쪽이 같아야 해서 여기 하나로 둔다.
import type { Firestore } from "@/server/firebase/firestore";

type StoredDoc = Record<string, unknown> | undefined;

export interface FakeState {
  /** `schedules` 컬렉션에 나간 날짜 범위 조회 기록 — 읽기량 검증의 핵심. */
  scheduleQueries: Array<{ from: string; to: string; workerId?: string; clientIds?: string[] }>;
  /** `holidays` 조회 횟수 — 달마다 중복으로 나가지 않아야 한다. */
  holidayQueries: number;
  /** 캐시에 기록된 문서 id 목록. */
  cacheWrites: string[];
  /** 동시에 진행 중인 `schedules` 조회 수의 최댓값 — 전체 재계산을 한꺼번에 띄우지 않는지(A3-004). */
  maxConcurrentScheduleQueries: number;
}

export function makeFakeDb(seed: {
  reportSources?: Record<string, Record<string, unknown>>;
  reportCaches?: Record<string, Record<string, unknown>>;
  holidayIndex?: Record<string, Record<string, unknown>>;
  /** 모든 `schedules` 조회가 돌려줄 근무 — 공휴일은 읽은 근무가 있을 때만 읽으므로 그 검증에 쓴다. */
  scheduleDocs?: Array<Record<string, unknown> & { id: string }>;
  /**
   * `schedules` 조회를 붙잡는다 — 조회 시점의 근무를 찍어 둔 뒤 이 프로미스가 풀릴 때 돌려준다.
   * 조회가 진행 중일 때 다른 저장이 커밋되는 경합을 재현한다.
   */
  holdScheduleQueries?: () => Promise<void>;
}): { db: Firestore; state: FakeState; caches: Record<string, Record<string, unknown>> } {
  const reportSources = seed.reportSources ?? {};
  const holidayIndex = seed.holidayIndex ?? {};
  const reportCaches: Record<string, Record<string, unknown>> = { ...(seed.reportCaches ?? {}) };
  const state: FakeState = { scheduleQueries: [], holidayQueries: 0, cacheWrites: [], maxConcurrentScheduleQueries: 0 };
  let scheduleQueriesInFlight = 0;

  const stores: Record<string, Record<string, Record<string, unknown>>> = { reportSources, holidayIndex };
  const snapshotOf = (collection: string, id: string) => ({
    id,
    data: (): StoredDoc => (stores[collection] ?? reportCaches)[id],
  });

  const docRef = (collection: string, id: string) => ({
    __collection: collection,
    id,
    get: async () => snapshotOf(collection, id),
    set: async (payload: Record<string, unknown>) => {
      reportCaches[id] = payload;
      state.cacheWrites.push(id);
    },
  });

  // where(...)를 몇 번 이어 붙여도 되는 최소 쿼리 빌더. 범위만 기록하고 빈 결과를 준다
  // (여기서 검증하는 것은 "무엇을 읽었는가"이지 집계 결과가 아니다 —
  //  집계 동일성은 domain/schedule/monthlyUsage.test.ts가 담당한다).
  type Bounds = { from?: string; to?: string; workerId?: string; clientIds?: string[] };
  const queryBuilder = (collection: string, bounds: Bounds) => ({
    where(field: unknown, op: string, value: unknown) {
      const next = { ...bounds };
      if (op === ">=") next.from = value as string;
      if (op === "<=") next.to = value as string;
      if (op === "==" && field === "workerId") next.workerId = value as string;
      if (op === "in" && field === "clientId") next.clientIds = value as string[];
      return queryBuilder(collection, next);
    },
    get: async () => {
      // 조회 시점의 근무를 찍는다 — 붙잡힌 동안 늘어난 근무는 이 조회에 들어가지 않는다(실제 스냅샷과 같다).
      const docs = collection === "schedules" ? [...(seed.scheduleDocs ?? [])] : [];
      if (collection === "schedules") {
        state.scheduleQueries.push({
          from: bounds.from ?? "",
          to: bounds.to ?? "",
          ...(bounds.workerId ? { workerId: bounds.workerId } : {}),
          ...(bounds.clientIds ? { clientIds: bounds.clientIds } : {}),
        });
        // 한 틱 양보해 동시에 띄운 조회가 겹치게 한다 — 겹친 수의 최댓값이 "한꺼번에 읽었는가"다.
        scheduleQueriesInFlight += 1;
        state.maxConcurrentScheduleQueries = Math.max(state.maxConcurrentScheduleQueries, scheduleQueriesInFlight);
        await Promise.resolve();
        if (seed.holdScheduleQueries) await seed.holdScheduleQueries();
        scheduleQueriesInFlight -= 1;
      }
      if (collection === "holidays") state.holidayQueries += 1;
      return { docs: docs.map(({ id, ...data }) => ({ id, data: (): StoredDoc => data })) };
    },
  });

  const db = {
    collection: (name: string) => ({
      ...queryBuilder(name, {}),
      doc: (id: string) => docRef(name, id),
    }),
    getAll: async (...refs: Array<{ __collection: string; id: string }>) =>
      refs.map((ref) => snapshotOf(ref.__collection, ref.id)),
  };

  return { db: db as unknown as Firestore, state, caches: reportCaches };
}

/** 조회마다 돌려줄 근무 1건(내용은 상관없다 — "읽은 근무가 있다"는 사실만 쓴다). */
export const ANY_SHIFT = {
  id: "s1", clientId: "c1", service: "활동지원", workerId: "w1",
  date: "2026-03-02", startTime: "09:00", endTime: "12:00", hours: 3,
};
