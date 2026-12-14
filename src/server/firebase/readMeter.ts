// src/server/firebase/readMeter.ts
// 읽기 계측기의 서버 쪽(설계 D7-03 · E43) — 서버 라우트가 Admin SDK로 읽은 수를 라우트별로 세어 인스턴스 메모리에 모았다가 5분마다
// `readMeter/{태평양 날짜}`에 더한다(쓰기 1건, increment). 브라우저 리스너 보고(`POST /api/read-meter`)도 같은 메모리에 더해 함께 보낸다.
//
// 세는 법 — 과금 단위 그대로: 쿼리 `max(1, 결과 수)`, 문서 읽기 1(없는 문서도), 집계(count) `max(1, ⌈값 / 1000⌉)`, 트랜잭션 안의 읽기 포함
// (재시도도 과금되므로 다시 센다). Admin SDK의 공개 읽기 메서드 다섯을 감싼다 — `Firestore.getAll`(문서 `get`도 이것을 거친다 —
// 둘 다 감싸면 두 번 센다)·`Query.get`·`AggregateQuery.get`(만들어질 때 — `meterAggregateQueriesWhenCreated`)·`Transaction.get`·`Transaction.getAll`.
// 라우트 이름은 핸들러 첫 줄의 `meterRoute("메서드 경로")`가 이 요청의 비동기 문맥에 싣는다(`src/architecture/read-meter.test.ts`가 강제).
//
// ⚠️ 세는 코드가 실패해도 읽기 결과는 그대로 돌려준다 — 계측이 앱을 멈추지 않는다. 보내지 못한 몫은 다음 보내기에 다시 싣는다.
// 인스턴스가 내려가기 전 5분치는 잃는다(못 센 몫 = Monitoring 총량 − 계측, `docs/설계-체계/08-성능-읽기지도.md` '측정 — 계측기').
import { AsyncLocalStorage } from "node:async_hooks";
import { after } from "next/server";
import { FieldValue, Firestore, Query, Transaction } from "firebase-admin/firestore";
import {
  READ_METER_FLUSH_INTERVAL_MS,
  type BrowserMeterReport,
  type ListenerReads,
} from "@/domain/admin/readMeter";
import { quotaDayKey } from "@/domain/shared/firestoreQuota";
import { getAdminDb } from "@/server/firebase/admin";

/** 라우트 밖(모듈 초기화·다른 요청 문맥 밖)에서 읽은 몫. */
export const UNROUTED_METER_KEY = "(라우트 밖)";
export const READ_METER_COLLECTION = "readMeter";

const routeContext = new AsyncLocalStorage<{ key: string }>();

const pending = {
  server: new Map<string, number>(),
  browser: new Map<string, ListenerReads>(),
};
let lastFlushAt = Date.now();
let flushInFlight = false;
let patched = false;

/**
 * 켜짐 — `READ_METER=1`이면 켜고 `0`이면 끈다. 값이 없으면 운영(Vercel·`next start`)에서만 켠다: 에뮬레이터(통합·e2e)와 단위 테스트는
 * 쓰기 수·쓴 문서를 단언하므로 계측 문서가 끼어들지 않게 끈다.
 */
export function readMeterEnabled(): boolean {
  if (process.env.READ_METER === "1") return true;
  if (process.env.READ_METER === "0") return false;
  return !process.env.FIRESTORE_EMULATOR_HOST && !process.env.VITEST;
}

function addServerReads(count: number, key: string): void {
  if (!(count > 0)) return;
  pending.server.set(key, (pending.server.get(key) ?? 0) + count);
}

function currentKey(): string {
  return routeContext.getStore()?.key ?? UNROUTED_METER_KEY;
}

/** 과금 단위로 센 결과 하나의 읽기 — 쿼리 결과·문서·집계·문서 목록. */
export function billedReads(result: unknown): number {
  if (Array.isArray(result)) return result.length;
  if (!result || typeof result !== "object") return 1;
  const value = result as { size?: unknown; docs?: unknown; data?: () => unknown };
  if (typeof value.size === "number" && Array.isArray(value.docs)) return Math.max(1, value.size);
  if (typeof value.data === "function" && !("exists" in value)) {
    const count = (value.data() as { count?: unknown } | undefined)?.count;
    return typeof count === "number" && count > 0 ? Math.max(1, Math.ceil(count / 1000)) : 1;
  }
  return 1;
}

type ReadMethodOwner = Record<string, unknown>;
const METERED = Symbol.for("smart-schedule.readMeter");

/** 프로토타입의 읽기 메서드 하나를 감싼다 — 부른 때의 라우트로, 결과가 오면 센다. 이미 감쌌으면 그대로 둔다. */
export function meterReadMethod(owner: ReadMethodOwner, name: string): void {
  const original = owner[name];
  if (typeof original !== "function" || (original as { [METERED]?: boolean })[METERED]) return;
  const wrapped = function (this: unknown, ...args: unknown[]) {
    const key = currentKey();
    const result = (original as (...input: unknown[]) => unknown).apply(this, args);
    if (!result || typeof (result as Promise<unknown>).then !== "function") return result;
    return (result as Promise<unknown>).then((value) => {
      try {
        addServerReads(billedReads(value), key);
      } catch {
        // 계측 실패는 읽기 결과를 바꾸지 않는다.
      }
      return value;
    });
  };
  Object.defineProperty(wrapped, METERED, { value: true });
  owner[name] = wrapped;
}

/**
 * 집계 쿼리의 `get` — ⚠️ `AggregateQuery`는 firebase-admin이 값으로 내보내지 않는다(타입만 — import하면 undefined).
 * 그래서 `count()`·`aggregate()`가 처음 만든 집계 쿼리의 프로토타입에 건다(한 번 걸면 `meterReadMethod`가 다시 감싸지 않는다).
 */
function meterAggregateQueriesWhenCreated(): void {
  const owner = Query.prototype as unknown as ReadMethodOwner;
  for (const name of ["count", "aggregate"]) {
    const original = owner[name];
    if (typeof original !== "function" || (original as { [METERED]?: boolean })[METERED]) continue;
    const wrapped = function (this: unknown, ...args: unknown[]) {
      const aggregate = (original as (...input: unknown[]) => unknown).apply(this, args);
      try {
        const prototype = aggregate && typeof aggregate === "object" ? Object.getPrototypeOf(aggregate) : null;
        if (prototype) meterReadMethod(prototype as ReadMethodOwner, "get");
      } catch {
        // 계측 실패는 집계 쿼리를 바꾸지 않는다.
      }
      return aggregate;
    };
    Object.defineProperty(wrapped, METERED, { value: true });
    owner[name] = wrapped;
  }
}

/** 읽기 메서드를 감싼다 — 하나가 실패해도 나머지는 건다(하나의 실패가 트랜잭션 읽기 계측까지 빼지 않게). */
function installReadMeter(): void {
  if (patched) return;
  patched = true;
  const steps: Array<[string, () => void]> = [
    ["Firestore.getAll", () => meterReadMethod(Firestore.prototype as unknown as ReadMethodOwner, "getAll")],
    ["Query.get", () => meterReadMethod(Query.prototype as unknown as ReadMethodOwner, "get")],
    ["AggregateQuery.get", meterAggregateQueriesWhenCreated],
    ["Transaction.get", () => meterReadMethod(Transaction.prototype as unknown as ReadMethodOwner, "get")],
    ["Transaction.getAll", () => meterReadMethod(Transaction.prototype as unknown as ReadMethodOwner, "getAll")],
  ];
  for (const [label, step] of steps) {
    try {
      step();
    } catch (error) {
      console.error(`read meter install failed: ${label}`, error);
    }
  }
}

/** 응답을 보낸 뒤 돌린다(Vercel은 그동안 함수를 살려 둔다). 요청 범위 밖(테스트)이면 바로 돌린다. */
function runAfterResponse(task: () => Promise<void>): void {
  try {
    after(task);
  } catch {
    void task();
  }
}

/**
 * 핸들러 첫 줄 — 이 요청의 읽기를 `key`("메서드 경로", 예: `"POST /api/schedules"`)로 센다. 5분이 지났고 모은 몫이 있으면 응답 뒤에 보낸다.
 * 이름은 정적 문자열이다 — 구조 테스트가 파일 경로·함수 이름과 맞는지 본다.
 */
export function meterRoute(key: string): void {
  if (!readMeterEnabled()) return;
  installReadMeter();
  routeContext.enterWith({ key });
  if (!flushInFlight && Date.now() - lastFlushAt >= READ_METER_FLUSH_INTERVAL_MS && hasPending()) {
    flushInFlight = true;
    runAfterResponse(async () => {
      try {
        await flushReadMeter(getAdminDb());
      } finally {
        flushInFlight = false;
      }
    });
  }
}

/** 브라우저 리스너 보고를 모은다(Firestore를 읽지도 쓰지도 않는다 — 다음 보내기에 실린다). */
export function addBrowserMeterReport(report: BrowserMeterReport): void {
  if (!readMeterEnabled()) return;
  for (const [label, value] of Object.entries(report)) {
    if (!value) continue;
    const current = pending.browser.get(label) ?? { first: 0, changes: 0 };
    pending.browser.set(label, { first: current.first + value.first, changes: current.changes + value.changes });
  }
}

function hasPending(): boolean {
  return pending.server.size > 0 || pending.browser.size > 0;
}

/**
 * 모은 몫을 오늘(태평양 날짜) 문서에 더한다 — 병합 쓰기 1건. 실패하면 몫을 되돌려 다음 보내기에 싣는다.
 * 하루가 바뀐 직후의 몫도 보내는 날에 든다(5분 이하 — 근사).
 */
export async function flushReadMeter(db: Firestore, now: Date = new Date()): Promise<void> {
  lastFlushAt = now.getTime();
  if (!hasPending()) return;
  const server = new Map(pending.server);
  const browser = new Map(pending.browser);
  pending.server.clear();
  pending.browser.clear();
  const payload: Record<string, unknown> = { updatedAt: now.toISOString() };
  if (server.size > 0) {
    payload.server = Object.fromEntries([...server].map(([key, reads]) => [key, FieldValue.increment(reads)]));
  }
  if (browser.size > 0) {
    payload.browser = Object.fromEntries([...browser].map(([label, value]) => [label, {
      first: FieldValue.increment(value.first),
      changes: FieldValue.increment(value.changes),
    }]));
  }
  try {
    await db.collection(READ_METER_COLLECTION).doc(quotaDayKey(now)).set(payload, { merge: true });
  } catch (error) {
    for (const [key, reads] of server) addServerReads(reads, key);
    for (const [label, value] of browser) {
      const current = pending.browser.get(label) ?? { first: 0, changes: 0 };
      pending.browser.set(label, { first: current.first + value.first, changes: current.changes + value.changes });
    }
    console.error("read meter flush failed", error);
  }
}

/** 테스트용 — 모은 몫을 들여다보고 비운다. */
export function takePendingReadMeterForTest(): { server: Record<string, number>; browser: Record<string, ListenerReads> } {
  const snapshot = {
    server: Object.fromEntries(pending.server),
    browser: Object.fromEntries(pending.browser),
  };
  pending.server.clear();
  pending.browser.clear();
  return snapshot;
}

/** 테스트용 — 이 문맥의 라우트로 `task`를 돌린다(핸들러의 `meterRoute`와 같은 효과, 켜짐과 무관). */
export function runInMeterRouteForTest<T>(key: string, task: () => T): T {
  return routeContext.run({ key }, task);
}
