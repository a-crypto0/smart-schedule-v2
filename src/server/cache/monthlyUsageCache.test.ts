// src/server/cache/monthlyUsageCache.test.ts
import { describe, expect, it } from "vitest";
import {
  MAX_FULL_RECOMPUTES_PER_REQUEST,
  RECOMPUTE_BUDGET_PER_REQUEST,
  getOrComputeMonthlyUsage,
  monthlyUsageWindow,
} from "@/server/cache/monthlyUsageCache";
import { ANY_SHIFT, makeFakeDb } from "@/server/cache/reportCacheFakeDb";
import { monthlyUsageSourceMonthKeys } from "@/domain/schedule/monthlyUsage";

// ── monthlyUsage 월 단위 캐시 ────────────────────────────────────────────
// 이 캐시가 연 1건이던 시절에는 연중 아무 근무 1건만 저장해도 창 전체(13개월)가
// 무효화되어 다음 조회가 13개월을 다시 스캔했다. 아래 테스트가 "저장한 달만
// 다시 읽는다"를 고정한다 — 이게 깨지면 무료 한도 초과가 재발한다.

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

  it("공휴일이 바뀌면 창 전체가 무효다 — 한 요청은 상한만큼만 다시 계산하고 나머지는 미룬다", async () => {
    const { db, state } = makeFakeDb({
      reportCaches: allFreshCaches(2026),
      reportSources: { "holidays-2026": { version: 1 } },
    });

    const { pendingMonths } = await getOrComputeMonthlyUsage(db, 2026, false);

    expect(state.scheduleQueries).toHaveLength(MAX_FULL_RECOMPUTES_PER_REQUEST);
    expect(pendingMonths).toHaveLength(13 - MAX_FULL_RECOMPUTES_PER_REQUEST);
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

  it("forceRefresh는 유효한 캐시도 다시 계산한다 — 상한만큼, 나머지 유효한 달은 캐시로 내준다", async () => {
    const { db, state } = makeFakeDb({ reportCaches: allFreshCaches(2026) });

    const { pendingMonths } = await getOrComputeMonthlyUsage(db, 2026, true);

    expect(state.scheduleQueries).toHaveLength(MAX_FULL_RECOMPUTES_PER_REQUEST);
    expect(state.cacheWrites).toHaveLength(MAX_FULL_RECOMPUTES_PER_REQUEST);
    expect(pendingMonths).toEqual([]);
  });

  it("여러 달을 다시 계산해도 공휴일은 연도당 한 번만 읽는다", async () => {
    // 프로미스를 메모하지 않으면 다시 계산하는 달마다 공휴일 조회가 중복된다.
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

    const { pendingMonths } = await getOrComputeMonthlyUsage(db, 2026, false);

    expect(state.scheduleQueries).toHaveLength(MAX_FULL_RECOMPUTES_PER_REQUEST);
    expect(state.scheduleQueries.every((query) => query.clientIds === undefined)).toBe(true);
    expect(pendingMonths).toHaveLength(13 - MAX_FULL_RECOMPUTES_PER_REQUEST);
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

describe("getOrComputeMonthlyUsage — 요청당 재계산 예산 (A3-004)", () => {
  /** 창의 각 달을 읽는 범위(전월 말일부터). 첫 달은 창 시작에서 잘린다. */
  const rangeOf = (key: string) => {
    const [y, m] = key.split("-").map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const from = key === "2025-12" ? "2025-12-01" : new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
    return { from, to: `${key}-${String(last).padStart(2, "0")}` };
  };
  const WINDOW = monthlyUsageWindow(2026).map(({ key }) => key);
  /** 모든 달이 유효하고, 게이트 상태(대상자 맵)가 비어 있는 캐시 — 이후 대상자를 아는 변경은 증분이 된다. */
  const gatedFreshCaches = () => Object.fromEntries(monthlyUsageWindow(2026).map((entry) => {
    const base = freshMonthCache(2026, entry);
    const gates = Object.fromEntries(Object.keys(base.sourceVersions)
      .filter((id) => id.startsWith("schedules-"))
      .map((id) => [id, { untracked: 0, clients: {} }]));
    return [`monthlyUsage-${entry.key}`, { ...base, gates }];
  }));

  it("콜드면 앞 달부터 상한만큼 **하나씩** 읽고, 다시 부를 때마다 이어 계산한다 — 달마다 한 번만", async () => {
    // 예전에는 13개월을 Promise.all로 한꺼번에 읽었다(연말 한 요청 ≈6~8만 읽기).
    const { db, state } = makeFakeDb({});

    const first = await getOrComputeMonthlyUsage(db, 2026, false);
    expect(state.scheduleQueries).toEqual(WINDOW.slice(0, MAX_FULL_RECOMPUTES_PER_REQUEST).map(rangeOf));
    expect(first.pendingMonths).toEqual(WINDOW.slice(MAX_FULL_RECOMPUTES_PER_REQUEST));
    expect(state.maxConcurrentScheduleQueries).toBe(1);

    // 화면이 하듯 끝날 때까지 다시 부른다.
    let result = first;
    let calls = 1;
    while (result.pendingMonths.length > 0) {
      result = await getOrComputeMonthlyUsage(db, 2026, false);
      calls += 1;
      expect(calls).toBeLessThanOrEqual(13);
    }
    expect(calls).toBe(Math.ceil(13 / MAX_FULL_RECOMPUTES_PER_REQUEST));
    // 이어 받아도 총 읽기는 한 번에 하던 것과 같다 — 같은 달을 두 번 읽지 않는다.
    expect(state.scheduleQueries).toEqual(WINDOW.map(rangeOf));
    expect(state.maxConcurrentScheduleQueries).toBe(1);
  });

  it("바뀐 대상자만 읽는 달은 바뀐 대상자 수만큼 예산을 쓴다 — 넘치는 달은 미루고 뒤의 싼 달은 계속 받는다", async () => {
    const { db, state } = makeFakeDb({
      reportCaches: gatedFreshCaches(),
      reportSources: {
        // 3월: 대상자를 아는 변경 → 3·4월은 c1만 다시 읽는다(각 1).
        "schedules-2026-03": { version: 1, trackedVersion: 1, clients: { c1: 1 } },
        // 7월·10월: 대상자를 모르는 변경 → 7·8월, 10·11월은 전체 재계산(각 40).
        "schedules-2026-07": { version: 1, trackedVersion: 0, clients: {} },
        "schedules-2026-10": { version: 1, trackedVersion: 0, clients: {} },
        // 12월: c2만(1).
        "schedules-2026-12": { version: 1, trackedVersion: 1, clients: { c2: 1 } },
      },
    });

    const { pendingMonths } = await getOrComputeMonthlyUsage(db, 2026, false);

    // 예산 80 = 1 + 1 + 40(7월) + 1(12월). 8월(40)은 남은 38을 넘어 미루고, 뒤의 12월(1)은 받는다.
    expect(state.scheduleQueries).toEqual([
      { ...rangeOf("2026-03"), clientIds: ["c1"] },
      { ...rangeOf("2026-04"), clientIds: ["c1"] },
      rangeOf("2026-07"),
      { ...rangeOf("2026-12"), clientIds: ["c2"] },
    ]);
    expect(pendingMonths).toEqual(["2026-08", "2026-10", "2026-11"]);
  });

  it("달마다 40명씩 바뀐 13개월도 한 요청은 예산(대상자-달 80 = 전체 2달분)만큼만 읽는다", async () => {
    // 리뷰 반영: 전체 재계산 달만 세면 마이그레이션·여러 달에 걸친 일괄 작업 뒤 한 요청이 13 × 40명 × ≈62건
    // ≈32,000건을 읽었다(대상자 40명 이하 센터에서는 모든 변경이 이 경로라 상한이 아무것도 막지 못했다).
    const clients = Object.fromEntries(Array.from({ length: 40 }, (_, index) => [`c${index}`, 1]));
    const { db, state } = makeFakeDb({
      reportCaches: gatedFreshCaches(),
      reportSources: Object.fromEntries(WINDOW.map((key) => [
        `schedules-${key}`, { version: 1, trackedVersion: 1, clients },
      ])),
    });

    const clientMonthsPerCall: number[] = [];
    for (let call = 0; call < 13; call += 1) {
      const before = state.scheduleQueries.length;
      const { pendingMonths } = await getOrComputeMonthlyUsage(db, 2026, false);
      const queries = state.scheduleQueries.slice(before);
      expect(queries.every((query) => query.clientIds !== undefined)).toBe(true);
      clientMonthsPerCall.push(queries.reduce((sum, query) => sum + (query.clientIds?.length ?? 0), 0));
      if (pendingMonths.length === 0) break;
    }

    expect(Math.max(...clientMonthsPerCall)).toBeLessThanOrEqual(RECOMPUTE_BUDGET_PER_REQUEST);
    expect(clientMonthsPerCall).toHaveLength(Math.ceil(13 / MAX_FULL_RECOMPUTES_PER_REQUEST));
    // 나눠 받아도 달마다 한 번씩만 읽는다 — 13개월 × 40명.
    expect(clientMonthsPerCall.reduce((sum, value) => sum + value, 0)).toBe(13 * 40);
  });

  it("상한에 걸린 달은 결과에서 빠진다 — 빈 사용량(0)으로 채우지 않는다", async () => {
    const { db } = makeFakeDb({ scheduleDocs: [ANY_SHIFT] });

    const { entries, pendingMonths } = await getOrComputeMonthlyUsage(db, 2026, false);

    const months = new Set(entries.map((entry) => entry.month));
    for (const key of pendingMonths) expect(months.has(key)).toBe(false);
  });

  it("forceRefresh는 가장 오래전에 계산한 달부터 다시 계산한다 — 거듭 부르면 창 전체가 차례로 새로 계산된다", async () => {
    const caches = allFreshCaches(2026);
    WINDOW.forEach((key, index) => {
      // 2026-05와 2026-09가 가장 오래됐다.
      const minute = key === "2026-05" ? "00" : key === "2026-09" ? "01" : String(10 + index);
      caches[`monthlyUsage-${key}`] = { ...caches[`monthlyUsage-${key}`], computedAt: `2020-01-01T00:${minute}:00.000Z` };
    });
    const { db, state } = makeFakeDb({ reportCaches: caches });

    const { pendingMonths } = await getOrComputeMonthlyUsage(db, 2026, true);

    // 계산은 창 순서로 한다(5월 → 9월).
    expect(state.scheduleQueries).toEqual([rangeOf("2026-05"), rangeOf("2026-09")]);
    expect(pendingMonths).toEqual([]);

    for (let call = 1; call < Math.ceil(13 / MAX_FULL_RECOMPUTES_PER_REQUEST); call += 1) {
      await getOrComputeMonthlyUsage(db, 2026, true);
    }
    expect(new Set(state.scheduleQueries.map((query) => query.to.slice(0, 7)))).toEqual(new Set(WINDOW));
  });

  it("forceRefresh에서 상한에 걸린 달의 캐시가 이미 낡았으면 내주지 않고 미룬다", async () => {
    const { db } = makeFakeDb({
      reportCaches: allFreshCaches(2026),
      reportSources: { "holidays-2026": { version: 1 } },
    });

    const { pendingMonths } = await getOrComputeMonthlyUsage(db, 2026, true);

    expect(pendingMonths).toHaveLength(13 - MAX_FULL_RECOMPUTES_PER_REQUEST);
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
