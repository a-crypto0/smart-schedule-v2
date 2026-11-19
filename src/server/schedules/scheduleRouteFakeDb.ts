// src/server/schedules/scheduleRouteFakeDb.ts
// **테스트 전용** — 근무 라우트(`server/routes/schedules.ts`) 특성 테스트가 쓰는 메모리 가짜 Firestore·세계·무작위 요청.
// 앱 코드는 이 파일을 import하지 않는다. 트랜잭션 함수가 끝까지 돌았을 때만 쓰기를 커밋하고(원자성),
// 트랜잭션 안의 읽기를 **순서대로** 기록한다(`reads`) — 라우트를 단계 함수로 나눠도 읽기 순서·조회 범위가 그대로인지 본다.
// 계산·판정·재배분·캐시 계획은 전부 실제 코드다. 세계와 무작위 저장 요청은 `schedules.saveRules.test.ts`·`schedules.mutationTrace.test.ts`가 함께 쓴다.
// 트랜잭션 밖 읽기·쓰기(`db.getAll`·`doc.get`·`doc.set`·`query.get`)도 받는다 — 대상자-월 캐시 빌더(`reportCache.getOrComputeClientMonthSchedules`)를
// 같은 세계에 대고 저장 → 저장자 달력 재요청을 함께 잰다(`saveRefetchReads.test.ts`). 밖 읽기도 `billedReads`에 더하고 `reads`(지문)에는 넣지 않는다.
// 트랜잭션 안 읽기는 **왕복**(round)마다 함께 끝난다(`readClock` — 3-4 3-c · P14). 읽기마다 보낸 왕복을 달아 두어(`readStageOf`) 지문이
// 단계 순서와 단계마다의 읽기 집합을 보고(`digestReadStages`·`digestReadSet`), 트랜잭션마다 걸린 왕복 수(`transactionRounds`)가 지연이다.
import { calcWork } from "@/domain/schedule/workCalculation";

type Ref = { id: string; path: string };
type Data = Record<string, unknown>;
type Where = [field: string, op: string, value: unknown];
type Query = { collection: string; wheres: Where[] };
type Write = { kind: "set" | "update" | "delete"; path: string; data?: Record<string, unknown>; merge?: boolean };
/** 트랜잭션 안의 읽기 1회 — `getAll`은 문서 경로(순서 그대로), `get`은 컬렉션과 조건(순서 그대로). */
export type Read = { getAll: string[] } | { get: string; where: Where[] };

export const routeFake = {
  docs: new Map<string, Record<string, unknown>>(),
  committed: [] as Write[],
  reads: [] as Read[],
  /** `assertScheduleTransactionWrites`에 넘어간 값 — 테스트가 그 함수를 감싸 채운다. */
  writeCounts: [] as number[],
  autoId: 0,
  /**
   * 트랜잭션 안의 과금 읽기 수(Firestore 규칙 — `getAll`은 문서마다 1(없는 문서도), 쿼리는 돌려준 문서 수, 0건이면 1).
   * 일괄 저장 계측(`bulkSaveReads.test.ts`)이 청크마다 센다. 지문(`digestReads`)에는 들어가지 않는다.
   */
  billedReads: 0,
  /**
   * 켜면 커밋된 쓰기를 `docs`에 반영한다 — 여러 요청(청크)을 잇따라 보내는 계측이 앞 청크가 저장한 근무를 다음 청크에서 읽게,
   * 캐시 게이트·대상자-월 캐시·신호도 Firestore처럼(병합·increment·delete) 남긴다. 지문 테스트는 요청마다 세계를 새로 심으므로
   * 끈 채로 둔다(`seedWorld`가 끈다).
   */
  applyCommits: false,
  /** 트랜잭션 밖 쓰기(`doc.set` — 캐시 빌더의 캐시 쓰기)의 문서 경로. 바로 `docs`에 반영한다. */
  outsideWrites: [] as string[],
  /** 읽기 전용(`{ readOnly: true }`)으로 연 트랜잭션 수 — 그 안의 쓰기는 던진다(사전 판정 경로가 쓰지 않는지 본다). */
  readOnlyTransactions: 0,
  /**
   * 트랜잭션마다 함수가 끝날(또는 던질) 때까지 걸린 **왕복** 수(커밋 왕복 제외) — 지연 ≈ 왕복 × 읽기 1회 지연. 직렬로 읽으면 읽기 횟수만큼,
   * 서로 기대지 않는 읽기를 함께 보내면 의존 단계 수만큼이다(3-4 3-c · P14).
   */
  transactionRounds: [] as number[],
  /** 0이면 왕복을 `setImmediate`로 넘기고, 아니면 이 ms만큼 `setTimeout`으로 — 벽시계 지연 벤치용. */
  roundLatencyMs: 0,
  /**
   * 읽기 오류 주입 — 맞는 읽기를 그 왕복이 끝날 때(`early`면 보내자마자) 이 오류로 실패시킨다. 독립 읽기를 함께 보내도 트랜잭션 함수가
   * 던지는 오류(= SDK가 재시도를 정하는 오류)가 직렬로 읽던 때와 같은지 본다.
   */
  failReads: [] as Array<{ match: (read: Read) => boolean; error: Error; early?: boolean }>,
};

/** 읽기 1회가 나간 트랜잭션(일련번호)과 왕복(보낸 때) — `reads`의 모양은 그대로 두고 따로 단다(`reads.length = 0`으로 비워도 어긋나지 않게). */
const readStages = new WeakMap<Read, { transaction: number; round: number }>();
let transactionSerial = 0;

export const readStageOf = (read: Read) => readStages.get(read);

const DELETE_FIELD = Symbol("delete");

const methodOf = (value: unknown): unknown => (value && typeof value === "object" ? (value as { methodName?: unknown }).methodName : undefined);
const isPlainMap = (value: unknown): value is Data =>
  !!value && typeof value === "object" && !Array.isArray(value) && typeof methodOf(value) !== "string";

/**
 * 쓰는 값 하나를 저장 값으로 — 센티널을 풀고(increment는 이전 숫자 + operand, 없으면 0에서; delete는 키 삭제) 평범한 값은 복사한다.
 * Firestore처럼 `undefined`는 거부한다(이 앱은 `ignoreUndefinedProperties`를 켜지 않아 실제 커밋이 실패한다). 맵은 `merge`일 때만
 * 이전 맵에 깊게 합친다(set merge) — update·set은 받은 맵으로 통째로 바꾼다.
 */
function resolveField(previous: unknown, value: unknown, path: string, merge: boolean): unknown {
  if (value === undefined) throw new Error(`fake: undefined 값(${path}) — Firestore가 거부한다`);
  const method = methodOf(value);
  if (typeof method === "string") {
    if (method.endsWith("delete")) return DELETE_FIELD;
    if (method.endsWith("increment")) return (typeof previous === "number" ? previous : 0) + Number((value as { operand?: unknown }).operand);
    throw new Error(`fake: 지원하지 않는 센티널 ${method}`);
  }
  if (Array.isArray(value)) return value.map((item, index) => resolveField(undefined, item, `${path}[${index}]`, false));
  if (isPlainMap(value)) return mergeMap(merge && isPlainMap(previous) ? previous : {}, value, path, merge);
  return value;
}

function mergeMap(base: Data, patch: Data, path: string, merge: boolean): Data {
  const next: Data = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    const resolved = resolveField(next[key], value, `${path}.${key}`, merge);
    if (resolved === DELETE_FIELD) delete next[key];
    else next[key] = resolved;
  }
  return next;
}

/** 쓰기 1건을 문서에 반영한다 — set은 통째로, set(merge)·update는 이전 문서에 합친다(set merge만 안쪽 맵까지 깊게). */
function applyWrite(write: Write) {
  if (write.kind === "delete") { routeFake.docs.delete(write.path); return; }
  const base = write.kind === "update" || write.merge ? routeFake.docs.get(write.path) ?? {} : {};
  routeFake.docs.set(write.path, mergeMap(base, write.data ?? {}, write.path, write.merge === true));
}

function matches(data: Record<string, unknown>, [field, op, value]: Where): boolean {
  const actual = data[field];
  if (op === "in") return (value as unknown[]).includes(actual);
  if (op === "==") return actual === value;
  if (op === ">=") return typeof actual === "string" && actual >= String(value);
  if (op === "<=") return typeof actual === "string" && actual <= String(value);
  throw new Error(`unsupported op ${op}`);
}

/** 쿼리가 돌려줄 문서 — 트랜잭션 안 `get`과 브라우저 조회 모델(`queryBilledReads`)이 같은 술어를 쓴다. */
function queryDocs(collection: string, wheres: Where[]) {
  return [...routeFake.docs.entries()]
    .filter(([path]) => path.startsWith(`${collection}/`))
    .filter(([, data]) => wheres.every((w) => matches(data, w)));
}

/**
 * 같은 조건의 쿼리 1건이 과금될 읽기 수(돌려준 문서 수, 0건이어도 1) — 기록(`reads`)·합계(`billedReads`)에는 넣지 않는다.
 * 브라우저 조회(검증 조회·짝 찾기)를 같은 세계에서 셀 때 쓴다 — 조회 모양은 서비스 테스트(`schedule-queries.service.test.ts`)가 고정한다.
 */
export function queryBilledReads(collection: string, wheres: Where[]): number {
  return Math.max(1, queryDocs(collection, wheres).length);
}

/**
 * 트랜잭션 밖 조회의 결과 순서 — Firestore처럼 범위 조건 필드 오름차순, 같으면 문서 id(코드 단위 순). 캐시 빌더가 쓰는 배열을
 * write-through 결과와 **순서까지** 견주기 위해서다. 트랜잭션 안 조회는 심은 순서 그대로 둔다(지문이 그 순서로 고정돼 있다).
 */
function inFirestoreOrder(collection: string, wheres: Where[], entries: Array<[string, Data]>): Array<[string, Data]> {
  const rangeField = wheres.find(([, op]) => op === ">=" || op === "<=")?.[0];
  const compare = (left: unknown, right: unknown) => (String(left) < String(right) ? -1 : String(left) > String(right) ? 1 : 0);
  return [...entries].sort(([leftPath, left], [rightPath, right]) =>
    (rangeField ? compare(left[rangeField], right[rangeField]) : 0)
    || compare(leftPath.slice(collection.length + 1), rightPath.slice(collection.length + 1)));
}

const snapshotOf = (path: string, id: string) => {
  const data = routeFake.docs.get(path);
  return { id, exists: data !== undefined, data: () => data };
};

type FakeQuery = Query & { where: (...w: Where) => FakeQuery; get: () => Promise<{ docs: Array<{ id: string; data: () => Data }> }> };

const makeQuery = (collection: string, wheres: Where[]): FakeQuery => ({
  collection,
  wheres,
  where: (...w: Where) => makeQuery(collection, [...wheres, w]),
  // 트랜잭션 밖 조회(캐시 빌더) — 돌려준 문서 수만큼(0건이어도 1) 과금.
  get: async () => {
    const docs = inFirestoreOrder(collection, wheres, queryDocs(collection, wheres))
      .map(([path, data]) => ({ id: path.slice(collection.length + 1), data: () => data }));
    routeFake.billedReads += Math.max(1, docs.length);
    return { docs };
  },
});

/** 문서 ref — 트랜잭션은 `id`·`path`만 쓰고, 트랜잭션 밖(캐시 빌더)은 `get`·`set`을 부른다. */
function makeDocRef(collection: string, id?: string) {
  const docId = id ?? `auto-${++routeFake.autoId}`;
  const path = `${collection}/${docId}`;
  return {
    id: docId,
    path,
    get: async () => {
      routeFake.billedReads += 1;
      return snapshotOf(path, docId);
    },
    set: async (data: Data, setOptions?: { merge?: boolean }) => {
      applyWrite({ kind: "set", path, data, ...(setOptions?.merge && { merge: true }) });
      routeFake.outsideWrites.push(path);
    },
  };
}

/**
 * 트랜잭션 하나의 **왕복 시계**. 읽기는 `serve()`로 다음 왕복을 기다리고, 왕복은 매크로태스크(`setImmediate`·`setTimeout`)로 넘어간다 —
 * 그 사이 마이크로태스크가 다 돌아 앞 왕복의 결과로 이어지는 읽기가 모두 나간 뒤 함께 끝난다(서버가 동시에 처리한 것과 같다).
 * SDK(@google-cloud/firestore 7 `withLazyStartedTransaction`)처럼 첫 읽기가 트랜잭션을 열고, 그 응답 전에 보낸 읽기는 첫 읽기 뒤로 줄 선다.
 */
function readClock() {
  const due: Array<() => void> = [];
  let round = 0;
  let scheduled = false;
  let begun: Promise<void> | undefined;
  const flush = () => {
    scheduled = false;
    round += 1;
    due.splice(0).forEach((resolve) => resolve());
  };
  const nextRound = () => new Promise<void>((resolve) => {
    due.push(resolve);
    if (scheduled) return;
    scheduled = true;
    if (routeFake.roundLatencyMs > 0) setTimeout(flush, routeFake.roundLatencyMs);
    else setImmediate(flush);
  });
  return {
    get round() { return round; },
    async serve(): Promise<void> {
      if (!begun) {
        begun = nextRound();
        return begun;
      }
      await begun;
      await nextRound();
    },
  };
}

/**
 * 가짜 `runTransaction` — 함수가 끝까지 돌았을 때만 쓰기를 커밋한다(원자성). Firestore처럼 쓰기 뒤 읽기는 던지고, 끝나지 않은 읽기가
 * 있는데 쓰거나 함수가 끝나면 던진다(모든 읽기가 끝난 뒤에 쓴다 — 함께 보낸 읽기를 기다리지 않은 코드를 잡는다).
 */
async function runFakeTransaction(fn: (tx: unknown) => Promise<unknown>, options?: { readOnly?: boolean }) {
  const staged: Write[] = [];
  const readOnly = options?.readOnly === true;
  if (readOnly) routeFake.readOnlyTransactions += 1;
  const clock = readClock();
  const serial = ++transactionSerial;
  let inFlight = 0;
  const stage = (write: Write) => {
    if (readOnly) throw new Error("fake: 읽기 전용 트랜잭션에 쓰기");
    if (inFlight > 0) throw new Error("fake: 끝나지 않은 읽기가 있는데 쓰기");
    staged.push(write);
  };
  const read = async <T,>(record: Read, answer: () => T): Promise<T> => {
    if (staged.length > 0) throw new Error("fake: 쓰기 뒤 읽기 — 트랜잭션은 모든 읽기가 쓰기보다 앞서야 한다");
    routeFake.reads.push(record);
    readStages.set(record, { transaction: serial, round: clock.round });
    const fault = routeFake.failReads.find((candidate) => candidate.match(record));
    if (fault?.early) throw fault.error;
    inFlight += 1;
    try {
      await clock.serve();
    } finally {
      inFlight -= 1;
    }
    if (fault) throw fault.error;
    return answer();
  };
  const transaction = {
    getAll: (...refs: Ref[]) => read({ getAll: refs.map((ref) => ref.path) }, () => {
      routeFake.billedReads += refs.length;
      return refs.map((ref) => snapshotOf(ref.path, ref.id));
    }),
    get: (query: Query) => read({ get: query.collection, where: query.wheres }, () => {
      const docs = queryDocs(query.collection, query.wheres)
        .map(([path, data]) => ({ id: path.slice(query.collection.length + 1), data: () => data }));
      routeFake.billedReads += Math.max(1, docs.length);
      return { docs };
    }),
    set: (ref: Ref, data: Record<string, unknown>, setOptions?: { merge?: boolean }) => {
      stage({ kind: "set", path: ref.path, data, ...(setOptions?.merge && { merge: true }) });
    },
    update: (ref: Ref, data: Record<string, unknown>) => { stage({ kind: "update", path: ref.path, data }); },
    delete: (ref: Ref) => { stage({ kind: "delete", path: ref.path }); },
  };
  const result = await fn(transaction).finally(() => routeFake.transactionRounds.push(clock.round));
  // 함수가 던지면 여기까지 오지 않는다 — 스테이징한 쓰기는 버려진다(원자성).
  if (inFlight > 0) throw new Error("fake: 트랜잭션 함수가 끝났는데 읽기가 남았다");
  routeFake.committed.push(...staged);
  if (routeFake.applyCommits) staged.forEach(applyWrite);
  return result;
}

/**
 * `@/server/firebase/admin`의 대역 — `vi.mock` 팩토리가 돌려준다. `Bearer staff-1`이면 사회복지사, `Bearer error:<코드>`면 인증이 그 코드로
 * 거부되고(임시 비밀번호·편집 권한 없음 등), 아니면 관리자.
 */
export function fakeAdminModule() {
  return {
    requireScheduleEditor: async (authorization: string | null) => {
      if (authorization?.startsWith("Bearer error:")) throw new Error(authorization.slice("Bearer error:".length));
      return authorization === "Bearer staff-1"
        ? { uid: "staff-1", name: "사회복지사", role: "staff" }
        : { uid: "admin-1", name: "관리자", role: "admin" };
    },
    getAdminDb: () => ({
      collection: (name: string) => ({
        doc: (id?: string) => makeDocRef(name, id),
        where: (...w: Where) => makeQuery(name, [w]),
      }),
      // 트랜잭션 밖 여러 문서 읽기(캐시 빌더의 소스 버전) — 문서마다 1(없는 문서도).
      getAll: async (...refs: Ref[]) => {
        routeFake.billedReads += refs.length;
        return refs.map((ref) => snapshotOf(ref.path, ref.id));
      },
      runTransaction: runFakeTransaction,
    }),
  };
}

// ── 세계(대상자·인력·공휴일·겸직 주거코치 근무) ─────────────────────────────

const HOLIDAYS = new Set(["2027-01-01"]);
const STAMP = { note: "", createdBy: "admin-1", updatedBy: "admin-1", createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z" };

function seedClient(id: string, over: Record<string, unknown> = {}) {
  routeFake.docs.set(`clients/${id}`, {
    name: `대상자-${id}`, assignedStaffIds: [], isActive: true, createdAt: STAMP.createdAt, ...over,
  });
}

function seedUser(id: string, roles: string[], over: Record<string, unknown> = {}) {
  routeFake.docs.set(`users/${id}`, {
    name: `인력-${id}`, role: roles[0], roles, isActive: true, createdAt: STAMP.createdAt, ...over,
  });
}

/** 왕복 기록·지연·오류 주입을 비운다 — 세계를 새로 심을 때(`seedWorld`·`seedBulkWorld`). */
export function resetReadClocks() {
  routeFake.transactionRounds.length = 0;
  routeFake.roundLatencyMs = 0;
  routeFake.failReads.length = 0;
}

/**
 * c1: 자정 분할·연간 10h · c2: 기본(240h) · c3: staff-1 담당 아님·연간 3h · c4: 연간 한도 형식 오류 · c5: 비활성 · c9: 문서 없음.
 * w1~w3: 지원인력 · w4: 비활성 · w5: 주거코치만 · w6: 주거코치+지원인력(겸직) · w9: 문서 없음 · vacant: 공백.
 */
export function seedWorld() {
  routeFake.docs.clear();
  routeFake.committed.length = 0;
  routeFake.reads.length = 0;
  routeFake.writeCounts.length = 0;
  routeFake.autoId = 0;
  routeFake.billedReads = 0;
  routeFake.applyCommits = false;
  routeFake.outsideWrites.length = 0;
  routeFake.readOnlyTransactions = 0;
  resetReadClocks();
  seedClient("c1", { assignedStaffIds: ["w1", "w2", "w3", "w4", "w5", "w6", "staff-1"], splitBonusAtMidnight: true, 돌봄코치AnnualLimit: 10 });
  seedClient("c2", { assignedStaffIds: ["w1", "w2", "w3", "w6", "staff-1"] });
  seedClient("c3", { assignedStaffIds: ["w1", "w2", "w3"], 돌봄코치AnnualLimit: 3 });
  seedClient("c4", { assignedStaffIds: ["w1", "w2", "staff-1"], 돌봄코치AnnualLimit: "제한 없음" });
  seedClient("c5", { assignedStaffIds: ["w1", "staff-1"], isActive: false });
  for (const id of ["w1", "w2", "w3"]) seedUser(id, ["worker"]);
  seedUser("w4", ["worker"], { isActive: false });
  seedUser("w5", ["coach"]);
  seedUser("w6", ["coach", "worker"]);
  routeFake.docs.set("holidayIndex/2026", { year: "2026", dates: {}, complete: true });
  routeFake.docs.set("holidayIndex/2027", { year: "2027", dates: { "2027-01-01": "신정" }, complete: true });
  routeFake.docs.set("houseCoachShifts/hs-work", {
    coachId: "w6", date: "2026-12-31", startTime: "08:00", endTime: "12:00", isOvernightEnd: false, ...STAMP,
  });
  routeFake.docs.set("houseCoachShifts/hs-leave", {
    coachId: "w6", date: "2027-01-01", dayType: "annualLeave", startTime: "00:00", endTime: "00:00", isOvernightEnd: false, ...STAMP,
  });
}

export interface Shift {
  clientId: string;
  workerId: string;
  service: string;
  date: string;
  startTime: string;
  endTime: string;
  isOvernightEnd?: boolean;
  pairSupport?: boolean;
}

/** 저장돼 있는 근무 — hours·bonusHours는 근무 1건만 보고 계산한 값(가산 캡을 나누기 전)이라 삭제가 형제를 고친다. */
export function seedSchedule(id: string, shift: Shift) {
  const client = routeFake.docs.get(`clients/${shift.clientId}`);
  const split = client?.splitBonusAtMidnight === true;
  const work = calcWork({
    date: shift.date, startTime: shift.startTime, endTime: shift.endTime, service: shift.service,
    isOvernightEnd: shift.isOvernightEnd ?? false, splitBonusAtMidnight: split,
  }, new Set(HOLIDAYS));
  const { isOvernightEnd, pairSupport, ...rest } = shift;
  routeFake.docs.set(`schedules/${id}`, {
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

// ── 시드 고정 무작위 ─────────────────────────────────────────────────────────

/** 시드 고정 난수(mulberry32). */
export function seeded(seed: number): () => number {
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
export function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${text.length}:${hash.toString(16).padStart(8, "0")}`;
}

export const pick = <T,>(random: () => number, items: readonly T[]): T => items[Math.floor(random() * items.length)];

export const DAYS = ["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"];
export const SLOTS: Array<[string, string, boolean]> = [
  ["09:00", "11:00", false], ["10:00", "12:00", false], ["10:30", "11:30", false], ["11:00", "12:00", false],
  ["08:00", "14:00", false], ["13:00", "17:00", false], ["00:00", "10:00", false], ["01:00", "03:00", false],
  ["22:00", "02:00", true], ["23:00", "06:00", true], ["20:00", "08:00", true],
];
const PAIR_SERVICES = new Set(["활동지원", "자부담", "돌봄코치", "일용근로"]);

export interface ShiftShape {
  clients: string[];
  workers: string[];
  services: string[];
  days: string[];
  slots: typeof SLOTS;
  pair: number;
}

/**
 * 저장 요청의 주제 — 갈래마다 표본이 모이게 근무 모양을 좁힌다.
 * mixed: 아무 모양(없는·비활성 대상자·인력 포함) · pair: 같은 대상자·같은 시간의 2인 지원
 * daily: 일일 한도(시니어 하드·기관형 대상자 축·방문형 근무자 축) · annual: 돌봄코치 연간 한도(연말 야간 포함)
 */
type Theme = "mixed" | "pair" | "daily" | "annual";

const THEMES: Record<Theme, ShiftShape> = {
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

export function randomShift(random: () => number, shape: ShiftShape): Shift {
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

/**
 * 저장 요청 1회 — 세계를 새로 심고 저장돼 있는 근무를 깐 뒤 보낼 항목과 편집자를 고른다.
 * 같은 시드 → 같은 요청 — saveRules(결과 지문)와 mutationTrace(읽기 지문)가 같은 400개 요청을 본다.
 */
export function randomSaveRequest(random: () => number): { items: Array<Shift & { id?: string; note: string }>; editor: "admin" | "staff" } {
  seedWorld();
  const shape = THEMES[pick(random, ["mixed", "mixed", "pair", "daily", "annual", "annual"] as const)];
  const existingIds: string[] = [];
  const existingCount = 2 + Math.floor(random() * 6);
  for (let index = 0; index < existingCount; index += 1) {
    const shift = randomShift(random, shape);
    // 저장돼 있는 근무는 실제로 저장될 수 있던 모양만 — 활성 대상자·문서 있는 인력(또는 공백).
    if (!["c1", "c2", "c3", "c4"].includes(shift.clientId) || ["w4", "w5", "w9"].includes(shift.workerId)) continue;
    seedSchedule(`e${index}`, shift);
    existingIds.push(`e${index}`);
  }
  const updatable = [...existingIds];
  const items = Array.from({ length: 1 + Math.floor(random() * 4) }, () => {
    const shift = randomShift(random, shape);
    if (updatable.length > 0 && random() < 0.35) {
      const [id] = updatable.splice(Math.floor(random() * updatable.length), 1);
      return { note: "", ...shift, id };
    }
    return { note: "", ...shift };
  });
  const editor = random() < 0.25 ? "staff" : "admin";
  return { items, editor };
}

/** 응답과 커밋된 쓰기 전체 — 자동 id는 처음 나온 순서로 바꾼다(값이 아니라 같은 id인지가 의미다). */
export function digestOutcome(status: number, body: unknown): string {
  return normalizeAutoIds(JSON.stringify({ status, body, writes: routeFake.committed }, (_key, value) => {
    if (value && typeof value === "object" && typeof (value as { methodName?: unknown }).methodName === "string") {
      return { fieldValue: (value as { methodName: string }).methodName, operand: (value as { operand?: unknown }).operand };
    }
    return value;
  }));
}

/** 트랜잭션 안의 읽기 순서·조회 조건과 커밋 전 쓰기 수 — 라우트를 나눠도 그대로여야 한다. */
export function digestReads(): string {
  return normalizeAutoIds(JSON.stringify({ reads: routeFake.reads, writeCounts: routeFake.writeCounts }));
}

/** 읽기를 (트랜잭션, 보낸 왕복)으로 묶은 **단계** — 처음 나온 순서. 같은 단계의 읽기는 함께 나갔다(서로 기대지 않는다). */
export function groupReadStages(reads: readonly Read[] = routeFake.reads): Read[][] {
  const stages = new Map<string, Read[]>();
  for (const read of reads) {
    const at = readStages.get(read);
    const key = at ? `${at.transaction}:${at.round}` : "?";
    stages.set(key, [...(stages.get(key) ?? []), read]);
  }
  return [...stages.values()];
}

/** 읽기 목록의 집합 표기 — 보낸 순서와 무관하게 정렬한다(같은 읽기가 둘이면 둘 다 남는다). */
const asReadSet = (reads: readonly Read[]) => reads.map((read) => JSON.stringify(read)).sort();

/** 단계 순서와 단계마다의 읽기 **집합**(단계 안에서 보낸 순서는 보지 않는다), 커밋 전 쓰기 수. */
export function digestReadStages(): string {
  return normalizeAutoIds(JSON.stringify({ stages: groupReadStages().map(asReadSet), writeCounts: routeFake.writeCounts }));
}

/** 읽기 전체의 **집합**(순서·단계와 무관)과 커밋 전 쓰기 수 — 읽기를 더하거나 빼거나 조회 범위를 바꾸지 않았으면 그대로다. */
export function digestReadSet(): string {
  return normalizeAutoIds(JSON.stringify({ reads: asReadSet(routeFake.reads), writeCounts: routeFake.writeCounts }));
}

function normalizeAutoIds(text: string): string {
  const ids = new Map<string, string>();
  return text.replace(/auto-\d+/g, (id) => {
    if (!ids.has(id)) ids.set(id, `auto#${ids.size}`);
    return ids.get(id)!;
  });
}
