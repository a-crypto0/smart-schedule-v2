// src/server/cache/reportCache.test.ts
import { describe, expect, it } from "vitest";
import {
  getOrComputeClientMonthSchedules,
  getOrComputeWorkerMonthSchedules,
  workerMonthSourceKeys,
  monthKeysFromCurrentAndPrevious,
  monthKeysFromDates,
  yearKeysFromDates,
} from "@/server/cache/reportCache";
import { ANY_SHIFT, makeFakeDb } from "@/server/cache/reportCacheFakeDb";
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

describe("인력·대상자 월 캐시 — 같은 캐시 문서 동시 요청은 한 번만 계산 (B4 P10)", () => {
  // 저장 직후 신호를 받은 화면들이 같은 대상자·인력을 함께 다시 받는다. 합치지 않으면 미스마다
  // 버전 3 + 캐시 1 + 근무 조회 + 캐시 쓰기가 요청 수만큼 나간다.
  it("같은 대상자·월 동시 2요청 → 근무 조회 1회·캐시 쓰기 1회, 두 요청 모두 같은 결과", async () => {
    const { db, state } = makeFakeDb({ scheduleDocs: [ANY_SHIFT] });

    const [a, b] = await Promise.all([
      getOrComputeClientMonthSchedules(db, "c1", 2026, 3, false),
      getOrComputeClientMonthSchedules(db, "c1", 2026, 3, false),
    ]);

    expect(state.scheduleQueries).toHaveLength(1);
    expect(state.cacheWrites).toEqual(["clientMonth-c1-2026-03"]);
    expect(a).toEqual(b);
    expect(a).toHaveLength(1);
  });

  it("같은 인력·월 동시 2요청 → 근무 조회 1회", async () => {
    const { db, state } = makeFakeDb({});

    await Promise.all([
      getOrComputeWorkerMonthSchedules(db, "w1", 2026, 8, false),
      getOrComputeWorkerMonthSchedules(db, "w1", 2026, 8, false),
    ]);

    expect(state.scheduleQueries).toEqual([{ from: "2026-07-31", to: "2026-09-01", workerId: "w1" }]);
    expect(state.cacheWrites).toEqual(["workerMonth-w1-2026-08"]);
  });

  // 리뷰 반영: 캐시 id만으로 합치면, 신호를 받고 보낸 요청이 그 저장 **전에** 시작한 계산에 얹혀 저장 전 근무를
  // 받는다. 브라우저는 그것을 새 신호 도장으로 남기므로 새 근무가 다음 변경·24시간 만료까지 안 보인다.
  it.each<[string, (db: Firestore) => Promise<Array<{ id: string }>>, string]>([
    ["대상자", (db) => getOrComputeClientMonthSchedules(db, "c1", 2026, 3, false), "schedulesClient-c1-2026-03"],
    ["인력", (db) => getOrComputeWorkerMonthSchedules(db, "w1", 2026, 3, false), "schedulesWorker-w1-2026-03"],
  ])("%s 축: 저장 뒤 버전을 읽은 요청은 저장 전에 시작한 계산에 얹히지 않는다", async (_axis, load, sourceId) => {
    let release!: () => void;
    let markStarted!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const started = new Promise<void>((resolve) => { markStarted = resolve; });
    const reportSources: Record<string, Record<string, unknown>> = {};
    const scheduleDocs = [{ ...ANY_SHIFT, id: "s1" }];
    const { db, state } = makeFakeDb({
      reportSources,
      scheduleDocs,
      holdScheduleQueries: () => { markStarted(); return held; },
    });

    // A: 버전 0을 읽고 근무 조회(s1만)가 진행 중이다.
    const before = load(db);
    await started;
    // 다른 저장이 커밋된다 — 근무와 소스 버전이 같은 transaction에서 바뀐다.
    scheduleDocs.push({ ...ANY_SHIFT, id: "s2" });
    reportSources[sourceId] = { version: 1 };
    // B: 그 저장의 신호를 보고 보낸 요청 — 버전 1을 읽는다.
    const after = load(db);
    release();

    expect((await before).map((schedule) => schedule.id)).toEqual(["s1"]);
    expect((await after).map((schedule) => schedule.id)).toEqual(["s1", "s2"]);
    expect(state.scheduleQueries).toHaveLength(2);
  });

  it("다른 대상자·다른 달은 합치지 않는다", async () => {
    const { db, state } = makeFakeDb({});

    await Promise.all([
      getOrComputeClientMonthSchedules(db, "c1", 2026, 3, false),
      getOrComputeClientMonthSchedules(db, "c2", 2026, 3, false),
      getOrComputeClientMonthSchedules(db, "c1", 2026, 4, false),
    ]);
    expect(state.scheduleQueries).toHaveLength(3);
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
