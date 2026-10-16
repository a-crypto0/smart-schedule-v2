import { describe, expect, it } from "vitest";
import {
  getOrComputeWorkerMonthSchedules,
  workerMonthSourceKeys,
  monthKeysFromCurrentAndPrevious,
  monthKeysFromDates,
  yearKeysFromDates,
} from "@/server/cache/reportCache";
import { getOrComputeMonthlyUsage, monthlyUsageWindow } from "@/server/cache/monthlyUsageCache";
import { monthlyUsageSourceMonthKeys } from "@/domain/schedule/monthlyUsage";
import type { Firestore } from "@/server/firebase/firestore";

describe("report cache source keys", () => {
  it("deduplicates month and year keys", () => {
    expect(monthKeysFromDates(["2026-06-01", "2026-06-30", "2026-07-01"]))
      .toEqual(["2026-06", "2026-07"]);
    expect(yearKeysFromDates(["2026-12-31", "2027-01-01"]))
      .toEqual(["2026", "2027"]);
  });

  it("invalidates both previous and current months when a shift moves", () => {
    expect(monthKeysFromCurrentAndPrevious(["2026-07-01"], ["2026-06-30"]))
      .toEqual(["2026-07", "2026-06"]);
  });
});

// ── monthlyUsage 월 단위 캐시 ────────────────────────────────────────────
// 이 캐시가 연 1건이던 시절에는 연중 아무 근무 1건만 저장해도 창 전체(13개월)가
// 무효화되어 다음 조회가 13개월을 다시 스캔했다. 아래 테스트가 "저장한 달만
// 다시 읽는다"를 고정한다 — 이게 깨지면 무료 한도 초과가 재발한다.

type StoredDoc = Record<string, unknown> | undefined;

interface FakeState {
  /** `schedules` 컬렉션에 나간 날짜 범위 조회 기록 — 읽기량 검증의 핵심. */
  scheduleQueries: Array<{ from: string; to: string; workerId?: string; clientIds?: string[] }>;
  /** `holidays` 조회 횟수 — 달마다 중복으로 나가지 않아야 한다. */
  holidayQueries: number;
  /** 캐시에 기록된 문서 id 목록. */
  cacheWrites: string[];
}

function makeFakeDb(seed: {
  reportSources?: Record<string, Record<string, unknown>>;
  reportCaches?: Record<string, Record<string, unknown>>;
  holidayIndex?: Record<string, Record<string, unknown>>;
  /** 모든 `schedules` 조회가 돌려줄 근무 — 공휴일은 읽은 근무가 있을 때만 읽으므로 그 검증에 쓴다. */
  scheduleDocs?: Array<Record<string, unknown> & { id: string }>;
}): { db: Firestore; state: FakeState; caches: Record<string, Record<string, unknown>> } {
  const reportSources = seed.reportSources ?? {};
  const holidayIndex = seed.holidayIndex ?? {};
  const reportCaches: Record<string, Record<string, unknown>> = { ...(seed.reportCaches ?? {}) };
  const state: FakeState = { scheduleQueries: [], holidayQueries: 0, cacheWrites: [] };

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
      if (collection === "schedules") {
        state.scheduleQueries.push({
          from: bounds.from ?? "",
          to: bounds.to ?? "",
          ...(bounds.workerId ? { workerId: bounds.workerId } : {}),
          ...(bounds.clientIds ? { clientIds: bounds.clientIds } : {}),
        });
      }
      if (collection === "holidays") state.holidayQueries += 1;
      const docs = collection === "schedules" ? seed.scheduleDocs ?? [] : [];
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
const ANY_SHIFT = {
  id: "s1", clientId: "c1", service: "활동지원", workerId: "w1",
  date: "2026-03-02", startTime: "09:00", endTime: "12:00", hours: 3,
};

/**
 * 소스 버전이 전부 0인 상태에서 유효한(히트하는) 월 캐시 문서.
 * 게이트 키를 손으로 적지 않고 `monthlyUsageSourceMonthKeys`에서 파생한다 — 손으로 적으면
 * 게이트가 바뀔 때 픽스처만 옛 키를 들고 남아 "전부 미스"가 되고, 그게 무슨 뜻인지
 * 테스트 이름만 봐서는 알 수 없다.
 */
function freshMonthCache(year: number, target: { year: number; month: number }) {
  return {
    scope: "monthlyUsage",
    entries: [],
    schemaVersion: 2,
    sourceVersions: {
      ...Object.fromEntries(
        monthlyUsageSourceMonthKeys(target.year, target.month, `${year - 1}-12-01`)
          .map((key) => [`schedules-${key}`, 0]),
      ),
      [`holidays-${year - 1}`]: 0,
      [`holidays-${year}`]: 0,
    },
  };
}

function allFreshCaches(year: number): Record<string, Record<string, unknown>> {
  return Object.fromEntries(
    monthlyUsageWindow(year).map((entry) => [`monthlyUsage-${entry.key}`, freshMonthCache(year, entry)]),
  );
}

describe("getOrComputeMonthlyUsage — 월 단위 무효화", () => {
  it("창은 전년도 12월 + 당해 12개월이다", () => {
    const keys = monthlyUsageWindow(2026).map(({ key }) => key);
    expect(keys[0]).toBe("2025-12");
    expect(keys).toHaveLength(13);
    expect(keys.at(-1)).toBe("2026-12");
  });

  it("모든 달 캐시가 유효하면 schedules를 한 번도 읽지 않는다", async () => {
    const { db, state } = makeFakeDb({ reportCaches: allFreshCaches(2026) });

    await getOrComputeMonthlyUsage(db, 2026, false);

    expect(state.scheduleQueries).toEqual([]);
    expect(state.cacheWrites).toEqual([]);
  });

  it("한 달 소스가 바뀌면 그 달과 **다음 달**만 다시 읽는다 (나머지 11개월은 캐시 유지)", async () => {
    // ⚠️ 다음 달까지 무효화되는 것이 맞다. 4월 사용량은 3/31에 시작해 자정을 넘긴 근무의
    // 4월 몫을 포함하므로 3월 근무에 의존한다. 예전에는 자기 달만 게이트라, 월말 야간
    // 근무를 저장해도 4월 캐시가 유효한 것으로 판정돼 그 근무의 4월 몫이 영원히 빠졌다
    // (이월·활동지원 잔여가 조용히 적게 잡힌다).
    // 읽기 예산 관점에서 중요한 성질은 그대로다 — 근무 1건이 13개월을 깨지 않는다.
    const { db, state } = makeFakeDb({
      reportCaches: allFreshCaches(2026),
      reportSources: { "schedules-2026-03": { version: 1 } },
    });

    await getOrComputeMonthlyUsage(db, 2026, false);

    expect([...state.scheduleQueries].sort((a, b) => a.from.localeCompare(b.from))).toEqual([
      { from: "2026-02-28", to: "2026-03-31" },
      { from: "2026-03-31", to: "2026-04-30" },
    ]);
    expect([...state.cacheWrites].sort()).toEqual(["monthlyUsage-2026-03", "monthlyUsage-2026-04"]);
  });

  it("공휴일이 바뀌면 창 전체가 다시 계산된다", async () => {
    const { db, state } = makeFakeDb({
      reportCaches: allFreshCaches(2026),
      reportSources: { "holidays-2026": { version: 1 } },
    });

    await getOrComputeMonthlyUsage(db, 2026, false);

    expect(state.scheduleQueries).toHaveLength(13);
  });

  it("through를 주면 그 달 이후는 캐시도 계산도 건드리지 않는다", async () => {
    // 당월(6월)을 편집하는 중 — 6월 소스가 바뀌어도 이월 응답은 영향을 받지 않아야 한다.
    const { db, state } = makeFakeDb({
      reportCaches: allFreshCaches(2026),
      reportSources: { "schedules-2026-06": { version: 1 }, "schedules-2026-09": { version: 1 } },
    });

    await getOrComputeMonthlyUsage(db, 2026, false, 6);

    expect(state.scheduleQueries).toEqual([]);
    expect(state.cacheWrites).toEqual([]);
  });

  it("창의 첫 달은 창 시작 이전을 읽지 않는다", async () => {
    const { db, state } = makeFakeDb({
      reportCaches: allFreshCaches(2026),
      reportSources: { "schedules-2025-12": { version: 1 } },
    });

    await getOrComputeMonthlyUsage(db, 2026, false);

    // 창의 첫 달은 창 시작(2025-12-01) 이전을 읽지 않는다 — 전월 컨텍스트가 잘린다.
    // 다음 달(2026-01)은 12월 근무에 의존하므로 함께 무효화된다.
    expect([...state.scheduleQueries].sort((a, b) => a.from.localeCompare(b.from))).toEqual([
      { from: "2025-12-01", to: "2025-12-31" },
      { from: "2025-12-31", to: "2026-01-31" },
    ]);
  });

  it("forceRefresh는 캐시를 무시하고 전부 다시 계산한다", async () => {
    const { db, state } = makeFakeDb({ reportCaches: allFreshCaches(2026) });

    await getOrComputeMonthlyUsage(db, 2026, true);

    expect(state.scheduleQueries).toHaveLength(13);
    expect(state.cacheWrites).toHaveLength(13);
  });

  it("13개월을 함께 재계산해도 공휴일은 연도당 한 번만 읽는다", async () => {
    // 달 처리는 병렬이라 프로미스를 메모하지 않으면 달마다 공휴일 조회가 중복된다.
    const { db, state } = makeFakeDb({ scheduleDocs: [ANY_SHIFT] });

    await getOrComputeMonthlyUsage(db, 2026, true);

    // 전년도 + 당해, 딱 2건.
    expect(state.holidayQueries).toBe(2);
  });

  it("읽은 근무가 없는 달(창의 미래 달 등)만 다시 계산하면 공휴일을 읽지 않는다", async () => {
    const { db, state } = makeFakeDb({});

    await getOrComputeMonthlyUsage(db, 2026, true);

    expect(state.holidayQueries).toBe(0);
  });
});

describe("getOrComputeMonthlyUsage — 바뀐 대상자만 다시 계산", () => {
  /** 게이트 상태(대상자 맵이 비어 있던 시점)를 함께 저장한 캐시. */
  function gatedMonthCache(year: number, target: { year: number; month: number }) {
    const base = freshMonthCache(year, target);
    const gates = Object.fromEntries(Object.keys(base.sourceVersions)
      .filter((id) => id.startsWith("schedules-"))
      .map((id) => [id, { untracked: 0, clients: {} }]));
    return { ...base, gates };
  }

  function allGatedCaches(year: number): Record<string, Record<string, unknown>> {
    return Object.fromEntries(
      monthlyUsageWindow(year).map((entry) => [`monthlyUsage-${entry.key}`, gatedMonthCache(year, entry)]),
    );
  }

  it("게이트 맵으로 바뀐 대상자를 알면 그 대상자만 읽는다 (그 달 + 다음 달)", async () => {
    const { db, state, caches } = makeFakeDb({
      reportCaches: allGatedCaches(2026),
      reportSources: { "schedules-2026-03": { version: 1, trackedVersion: 1, clients: { c1: 1 } } },
    });

    await getOrComputeMonthlyUsage(db, 2026, false);

    expect([...state.scheduleQueries].sort((a, b) => a.from.localeCompare(b.from))).toEqual([
      { from: "2026-02-28", to: "2026-03-31", clientIds: ["c1"] },
      { from: "2026-03-31", to: "2026-04-30", clientIds: ["c1"] },
    ]);
    expect(caches["monthlyUsage-2026-03"].recompute).toEqual({ mode: "clients", clients: 1 });
    expect(caches["monthlyUsage-2026-03"].gates).toEqual({
      "schedules-2026-02": { untracked: 0, clients: {} },
      "schedules-2026-03": { untracked: 0, clients: { c1: 1 } },
    });
  });

  it("대상자를 모르는 변경(맵 없이 오른 version)이 끼면 그 달은 전체를 읽는다", async () => {
    const { db, state, caches } = makeFakeDb({
      reportCaches: allGatedCaches(2026),
      reportSources: { "schedules-2026-03": { version: 2, trackedVersion: 1, clients: { c1: 1 } } },
    });

    await getOrComputeMonthlyUsage(db, 2026, false);

    expect(state.scheduleQueries.every((query) => query.clientIds === undefined)).toBe(true);
    expect(state.scheduleQueries).toHaveLength(2);
    expect(caches["monthlyUsage-2026-04"].recompute).toEqual({ mode: "full" });
  });

  it("게이트 상태가 없는 옛 캐시는 한 번 전체 계산하고 상태를 남긴다", async () => {
    const { db, state, caches } = makeFakeDb({
      reportCaches: allFreshCaches(2026),
      reportSources: { "schedules-2026-03": { version: 1, trackedVersion: 1, clients: { c1: 1 } } },
    });

    await getOrComputeMonthlyUsage(db, 2026, false);

    expect(state.scheduleQueries.every((query) => query.clientIds === undefined)).toBe(true);
    expect(caches["monthlyUsage-2026-03"].gates).toBeDefined();
  });

  it("공휴일이 바뀌면 대상자 맵이 있어도 전체를 다시 계산한다 (가산은 모든 대상자에 걸린다)", async () => {
    const { db, state } = makeFakeDb({
      reportCaches: allGatedCaches(2026),
      reportSources: {
        "holidays-2026": { version: 1 },
        "schedules-2026-03": { version: 1, trackedVersion: 1, clients: { c1: 1 } },
      },
    });

    await getOrComputeMonthlyUsage(db, 2026, false);

    expect(state.scheduleQueries).toHaveLength(13);
    expect(state.scheduleQueries.every((query) => query.clientIds === undefined)).toBe(true);
  });

  it("바뀐 대상자가 너무 많으면 대상자별로 나눠 읽지 않고 전체를 읽는다", async () => {
    const clients = Object.fromEntries(Array.from({ length: 41 }, (_, index) => [`c${index}`, 1]));
    const { db, state } = makeFakeDb({
      reportCaches: allGatedCaches(2026),
      reportSources: { "schedules-2026-03": { version: 41, trackedVersion: 41, clients } },
    });

    await getOrComputeMonthlyUsage(db, 2026, false);

    expect(state.scheduleQueries).toHaveLength(2);
    expect(state.scheduleQueries.every((query) => query.clientIds === undefined)).toBe(true);
  });
});

describe("공휴일 연 색인", () => {
  it("완전한 색인(`complete`)이 있으면 holidays를 범위로 읽지 않는다", async () => {
    const { db, state } = makeFakeDb({
      scheduleDocs: [ANY_SHIFT],
      holidayIndex: {
        "2025": { complete: true, dates: { "2025-12-25": "성탄절" } },
        "2026": { complete: true, dates: {} },
      },
    });

    await getOrComputeMonthlyUsage(db, 2026, true);

    expect(state.holidayQueries).toBe(0);
  });

  it("조각 색인(증분 갱신만 된 문서)은 믿지 않고 원본을 읽는다", async () => {
    const { db, state } = makeFakeDb({
      scheduleDocs: [ANY_SHIFT],
      holidayIndex: { "2026": { dates: { "2026-03-01": "삼일절" } } },
    });

    await getOrComputeMonthlyUsage(db, 2026, true);

    expect(state.holidayQueries).toBe(2);
  });
});

describe("getOrComputeWorkerMonthSchedules — 근무자별 무효화", () => {
  /** 소스 버전이 전부 0인 상태에서 히트하는 근무자 월 캐시. */
  function freshWorkerCache(workerId: string, keys: string[]) {
    return {
      scope: "workerMonth",
      schedules: [],
      schemaVersion: 1,
      sourceVersions: Object.fromEntries(keys.map((key) => [`schedulesWorker-${workerId}-${key}`, 0])),
    };
  }

  it("자정 넘김 때문에 앞뒤 1일을 포함하고, 전월·당월·익월 버전으로 게이팅한다", async () => {
    const { db, state } = makeFakeDb({});
    await getOrComputeWorkerMonthSchedules(db, "w1", 2026, 8, false);
    expect(state.scheduleQueries).toEqual([
      { from: "2026-07-31", to: "2026-09-01", workerId: "w1" },
    ]);
    expect(state.cacheWrites).toEqual(["workerMonth-w1-2026-08"]);
  });

  it("캐시가 유효하면 schedules를 읽지 않는다", async () => {
    const { db, state } = makeFakeDb({
      reportCaches: { "workerMonth-w1-2026-08": freshWorkerCache("w1", ["2026-07", "2026-08", "2026-09"]) },
    });
    await getOrComputeWorkerMonthSchedules(db, "w1", 2026, 8, false);
    expect(state.scheduleQueries).toEqual([]);
  });

  it("**다른 사람**의 근무가 저장돼도 내 캐시는 그대로다 (이 분할의 핵심)", async () => {
    // 조직 단위 `schedules` 버전으로 게이팅하면 누가 어디서 1건만 저장해도 지원인력
    // 150명의 캐시가 전부 식는다 — 근무 입력 시간대엔 사실상 상시 콜드가 된다.
    const { db, state } = makeFakeDb({
      reportSources: { "schedulesWorker-w2-2026-08": { version: 7 }, "schedules-2026-08": { version: 9 } },
      reportCaches: { "workerMonth-w1-2026-08": freshWorkerCache("w1", ["2026-07", "2026-08", "2026-09"]) },
    });
    await getOrComputeWorkerMonthSchedules(db, "w1", 2026, 8, false);
    expect(state.scheduleQueries).toEqual([]);
  });

  it("본인 근무가 바뀌면 다시 읽는다", async () => {
    const { db, state } = makeFakeDb({
      reportSources: { "schedulesWorker-w1-2026-08": { version: 1 } },
      reportCaches: { "workerMonth-w1-2026-08": freshWorkerCache("w1", ["2026-07", "2026-08", "2026-09"]) },
    });
    await getOrComputeWorkerMonthSchedules(db, "w1", 2026, 8, false);
    expect(state.scheduleQueries).toHaveLength(1);
  });

  it("이웃 달 변경도 이 달 응답을 낡게 만든다 (월 앞뒤 1일이 화면에 나온다)", async () => {
    const { db, state } = makeFakeDb({
      reportSources: { "schedulesWorker-w1-2026-09": { version: 1 } },
      reportCaches: { "workerMonth-w1-2026-08": freshWorkerCache("w1", ["2026-07", "2026-08", "2026-09"]) },
    });
    await getOrComputeWorkerMonthSchedules(db, "w1", 2026, 8, false);
    expect(state.scheduleQueries).toHaveLength(1);
  });
});

describe("workerMonthSourceKeys", () => {
  it("(근무자, 월) 쌍으로 중복 없이 접는다", () => {
    expect(workerMonthSourceKeys([
      { workerId: "w1", date: "2026-08-03" },
      { workerId: "w1", date: "2026-08-20" },
      { workerId: "w1", date: "2026-09-01" },
      { workerId: "w2", date: "2026-08-03" },
    ])).toEqual(["w1-2026-08", "w1-2026-09", "w2-2026-08"]);
  });

  it("근무자·날짜가 없는 항목은 버린다 (공백 근무는 근무자 축이 없다)", () => {
    expect(workerMonthSourceKeys([{ workerId: "", date: "2026-08-03" }, { date: "2026-08-03" }])).toEqual([]);
  });
});
