// src/server/firebase/fakeFirebaseAdmin.ts
// **테스트 전용** — 라우트 핸들러 테스트가 쓰는 Admin SDK(Firestore·Auth) 메모리 대역. 앱 코드는 이 파일을 import하지 않는다.
//
// 인증 경계(`requireActiveUser`·`requireAdmin`·`requireScheduleEditor`)와 레이트리밋·디렉터리 갱신·감사 빌더는 **진짜**를 돌리고
// 그 아래 SDK만 바꾼다 — 라우트 테스트가 경계를 흉내 내 역할을 직접 건네면 "어느 경계를 부르는가"·겸직의 합집합·점검 중·토큰 폐기
// 확인이 시험되지 않는다(A3-008). 쓰는 쪽은 `vi.mock` 팩토리에서 이 파일을 동적으로 불러 세 모듈을 바꾼다 — `firebase-admin/app`은
// `fakeAppModule`, `firebase-admin/auth`는 `fakeAuthModule`, `@/server/firebase/firestore`는 원래 모듈에 `getFirestore`만
// `fakeGetFirestore`로(예: `server/routes/todos.test.ts` 첫머리). FieldValue·FieldPath는 진짜다(쓰기의 센티널을 아래에서 푼다).
// 이 파일은 아무것도 import하지 않는다 — 대역 팩토리 안에서 불러도 다른 대역과 엉키지 않게.
//
// 의미: 트랜잭션·배치는 함수가 끝까지 돌거나 commit할 때만 쓰기를 반영한다(원자성). set은 통째로, set(merge)는 안쪽 맵까지 합치고,
// update는 점(`a.b`)을 필드 경로로 읽으며 없는 문서면 던진다. `log`에 읽기·쓰기를 순서대로 남긴다(`get users/u1`·`tx.get …`·`commit …`).
// 스냅샷의 `updateTime`은 그 문서에 반영된 쓰기 수(`{ fakeVersion }`)이고, update의 `{ lastUpdateTime }` 조건이 다르면 커밋 전체가
// Firestore처럼 FAILED_PRECONDITION(code 9)으로 거부된다.
// 토큰은 `Bearer <uid>`이고 `revoked`는 폐기·위조, `disabled`는 Auth 사용 중지(민감 경로의 폐기 확인이 알아챈다)다.

type Data = Record<string, unknown>;
type Filter = [field: string, op: string, value: unknown];
export type FakeWrite = { kind: "set" | "update" | "delete"; path: string; data?: Data; merge?: boolean; lastUpdateTime?: unknown };

interface FakeAuthUser { uid: string; email?: string; displayName?: string; disabled: boolean }

export const fakeFirebase = {
  docs: new Map<string, Data>(),
  /** 문서마다 반영된 쓰기 수 — 스냅샷의 `updateTime`. 심은 문서는 0이다. */
  versions: new Map<string, number>(),
  /** 읽기·쓰기 기록(순서대로) — 인증 경계의 `get users/<uid>`·`get systemOperations/data-reset`도 들어간다. */
  log: [] as string[],
  /** 반영된 쓰기(커밋 순서대로). */
  writes: [] as FakeWrite[],
  authUsers: new Map<string, FakeAuthUser>(),
  /** 토큰 확인을 뺀 Auth 호출 — `updateUser u1 {"disabled":true}`. */
  authCalls: [] as string[],
  /** Auth 실패 주입 — 메서드(와 `match`)가 맞는 호출은 이 오류로 실패한다(지울 때까지). */
  authFailures: [] as Array<{ method: string; match?: (uid: string, detail: unknown) => boolean; error: Error }>,
  /** 커밋 실패 주입 — 처음 맞는 것 하나가 한 번 던진다(트랜잭션·배치·문서 직접 쓰기). */
  commitFailures: [] as Array<{ match: (writes: FakeWrite[]) => boolean; error: Error }>,
  /** `verifyIdToken`의 두 번째 인자(토큰 폐기 확인) 기록. */
  checkRevoked: [] as boolean[],
  /** 토큰의 `auth_time`(초). 없으면 지금 — 비밀번호 변경의 최근 로그인 판정용. */
  authTime: undefined as number | undefined,
  autoId: 0,
};

export function resetFakeFirebase(): void {
  fakeFirebase.docs.clear();
  fakeFirebase.versions.clear();
  fakeFirebase.log.length = 0;
  fakeFirebase.writes.length = 0;
  fakeFirebase.authUsers.clear();
  fakeFirebase.authCalls.length = 0;
  fakeFirebase.authFailures.length = 0;
  fakeFirebase.commitFailures.length = 0;
  fakeFirebase.checkRevoked.length = 0;
  fakeFirebase.authTime = undefined;
  fakeFirebase.autoId = 0;
}

/** 활성 사용자 문서 + Auth 계정을 심고 그 사람의 인증 헤더를 돌려준다. */
export function seedFakeUser(uid: string, roles: readonly string[], over: Data = {}): string {
  fakeFirebase.docs.set(`users/${uid}`, { name: uid, role: roles[0], roles: [...roles], isActive: true, ...over });
  fakeFirebase.authUsers.set(uid, { uid, email: `${uid}@center.local`, displayName: uid, disabled: false });
  return `Bearer ${uid}`;
}

/** 이 경로 접두어로 반영된 쓰기. */
export function fakeWritesTo(prefix: string): FakeWrite[] {
  return fakeFirebase.writes.filter((write) => write.path.startsWith(prefix));
}

// ── 쓰기 반영(센티널·병합) ─────────────────────────────────────────────

const DELETE_FIELD = Symbol("delete");

const methodOf = (value: unknown): unknown =>
  (value && typeof value === "object" ? (value as { methodName?: unknown }).methodName : undefined);
const isPlainMap = (value: unknown): value is Data =>
  !!value && typeof value === "object" && [Object.prototype, null].includes(Object.getPrototypeOf(value));

/** 쓰는 값 하나 — 센티널(delete·increment)을 풀고, 맵은 `merge`일 때만 이전 맵에 합친다. `undefined`는 Firestore처럼 거부한다. */
function resolveField(previous: unknown, value: unknown, path: string, merge: boolean): unknown {
  if (value === undefined) throw new Error(`fake: undefined 값(${path}) — Firestore가 거부한다`);
  const method = methodOf(value);
  if (typeof method === "string") {
    if (method.endsWith("delete")) return DELETE_FIELD;
    if (method.endsWith("increment")) {
      return (typeof previous === "number" ? previous : 0) + Number((value as { operand?: unknown }).operand);
    }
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

/** update — 키의 점은 필드 경로다(`deletedCounts.schedules`). 맵 값은 그 필드를 통째로 바꾼다. */
function applyUpdate(base: Data, patch: Data, path: string): Data {
  const next = structuredClone(base);
  for (const [key, value] of Object.entries(patch)) {
    const segments = key.split(".");
    let parent = next;
    for (const segment of segments.slice(0, -1)) {
      if (!isPlainMap(parent[segment])) parent[segment] = {};
      parent = parent[segment] as Data;
    }
    const leaf = segments[segments.length - 1];
    const resolved = resolveField(parent[leaf], value, `${path}.${key}`, false);
    if (resolved === DELETE_FIELD) delete parent[leaf];
    else parent[leaf] = resolved;
  }
  return next;
}

const versionOf = (path: string) => fakeFirebase.versions.get(path) ?? 0;

function applyWrite(write: FakeWrite): void {
  const { docs } = fakeFirebase;
  const precondition = (write.lastUpdateTime as { fakeVersion?: number } | undefined)?.fakeVersion;
  if (precondition !== undefined && (!docs.has(write.path) || precondition !== versionOf(write.path))) {
    throw Object.assign(new Error(`9 FAILED_PRECONDITION: fake — ${write.path}의 updateTime이 조건과 다르다`), { code: 9 });
  }
  if (write.kind === "delete") {
    docs.delete(write.path);
  } else if (write.kind === "update") {
    const base = docs.get(write.path);
    if (!base) throw new Error(`fake: update — 문서가 없다(${write.path}). Firestore는 NOT_FOUND로 거부한다`);
    docs.set(write.path, applyUpdate(base, write.data ?? {}, write.path));
  } else {
    const base = write.merge ? docs.get(write.path) ?? {} : {};
    docs.set(write.path, mergeMap(base, write.data ?? {}, write.path, write.merge === true));
  }
  fakeFirebase.versions.set(write.path, versionOf(write.path) + 1);
  fakeFirebase.writes.push(write);
}

/** 쓰기 묶음 하나를 원자적으로 — 주입한 실패가 맞으면 아무것도 반영하지 않고 던진다. */
function commitWrites(writes: FakeWrite[]): void {
  const index = fakeFirebase.commitFailures.findIndex((failure) => failure.match(writes));
  if (index >= 0) {
    const [failure] = fakeFirebase.commitFailures.splice(index, 1);
    fakeFirebase.log.push(`commit-failed ${writes.map((write) => `${write.kind}:${write.path}`).join(",")}`);
    throw failure.error;
  }
  const before = new Map(fakeFirebase.docs);
  const versionsBefore = new Map(fakeFirebase.versions);
  const writeCount = fakeFirebase.writes.length;
  try {
    writes.forEach(applyWrite);
  } catch (error) {
    fakeFirebase.docs.clear();
    before.forEach((data, path) => fakeFirebase.docs.set(path, data));
    fakeFirebase.versions.clear();
    versionsBefore.forEach((version, path) => fakeFirebase.versions.set(path, version));
    fakeFirebase.writes.length = writeCount;
    throw error;
  }
  if (writes.length > 0) fakeFirebase.log.push(`commit ${writes.map((write) => `${write.kind}:${write.path}`).join(",")}`);
}

// ── 읽기(문서·쿼리) ──────────────────────────────────────────────────

interface FakeRef { id: string; path: string }

function snapshotOf(path: string) {
  const data = fakeFirebase.docs.get(path);
  const id = path.slice(path.indexOf("/") + 1);
  return {
    id,
    ref: makeDocRef(path.slice(0, path.indexOf("/")), id),
    exists: data !== undefined,
    updateTime: data === undefined ? undefined : { fakeVersion: versionOf(path) },
    data: () => data,
  };
}

function matches(data: Data, [field, op, value]: Filter): boolean {
  const actual = data[field];
  switch (op) {
    case "==": return actual === value;
    case "!=": return actual !== value;
    case "in": return (value as unknown[]).includes(actual);
    case "array-contains": return Array.isArray(actual) && actual.includes(value);
    case ">=": return String(actual) >= String(value);
    case "<=": return String(actual) <= String(value);
    case ">": return String(actual) > String(value);
    case "<": return String(actual) < String(value);
    default: throw new Error(`fake: 모르는 연산자 ${op}`);
  }
}

interface FakeQuery { collection: string; filters: Filter[]; max?: number }

function runQuery({ collection, filters, max }: FakeQuery) {
  const docs = [...fakeFirebase.docs.entries()]
    .filter(([path]) => path.startsWith(`${collection}/`) && !path.slice(collection.length + 1).includes("/"))
    .filter(([, data]) => filters.every((filter) => matches(data, filter)))
    .slice(0, max)
    .map(([path]) => snapshotOf(path));
  return { docs, empty: docs.length === 0, size: docs.length };
}

const describeQuery = ({ collection, filters }: FakeQuery) =>
  [collection, ...filters.map(([field, op, value]) => `${field} ${op} ${JSON.stringify(value)}`)].join(" ");

function makeQuery(query: FakeQuery) {
  return {
    ...query,
    where: (field: string, op: string, value: unknown) => makeQuery({ ...query, filters: [...query.filters, [field, op, value]] }),
    limit: (max: number) => makeQuery({ ...query, max }),
    get: async () => {
      fakeFirebase.log.push(`query ${describeQuery(query)}`);
      return runQuery(query);
    },
    count: () => ({
      get: async () => {
        fakeFirebase.log.push(`count ${describeQuery(query)}`);
        return { data: () => ({ count: runQuery(query).size }) };
      },
    }),
  };
}

function makeDocRef(collection: string, id?: string) {
  const docId = id ?? `auto-${++fakeFirebase.autoId}`;
  const path = `${collection}/${docId}`;
  return {
    id: docId,
    path,
    get: async () => {
      fakeFirebase.log.push(`get ${path}`);
      return snapshotOf(path);
    },
    set: async (data: Data, options?: { merge?: boolean }) => commitWrites([{ kind: "set", path, data, ...(options?.merge && { merge: true }) }]),
    update: async (data: Data) => commitWrites([{ kind: "update", path, data }]),
    delete: async () => commitWrites([{ kind: "delete", path }]),
  };
}

// ── 트랜잭션·배치 ───────────────────────────────────────────────────

/** 쓰기를 모아 두는 쓰기 대상 — 트랜잭션·배치가 같은 모양이다. */
function stagingWriter(staged: FakeWrite[]) {
  return {
    set: (ref: FakeRef, data: Data, options?: { merge?: boolean }) => {
      staged.push({ kind: "set", path: ref.path, data, ...(options?.merge && { merge: true }) });
    },
    update: (ref: FakeRef, data: Data, precondition?: { lastUpdateTime?: unknown }) => {
      staged.push({ kind: "update", path: ref.path, data, ...(precondition?.lastUpdateTime !== undefined && { lastUpdateTime: precondition.lastUpdateTime }) });
    },
    delete: (ref: FakeRef) => { staged.push({ kind: "delete", path: ref.path }); },
  };
}

async function runTransaction<T>(fn: (transaction: unknown) => Promise<T>): Promise<T> {
  const staged: FakeWrite[] = [];
  const read = <R>(entry: string, answer: () => R): Promise<R> => {
    if (staged.length > 0) throw new Error("fake: 쓰기 뒤 읽기 — 트랜잭션은 모든 읽기가 쓰기보다 앞서야 한다");
    fakeFirebase.log.push(entry);
    return Promise.resolve(answer());
  };
  const transaction = {
    ...stagingWriter(staged),
    get: (target: FakeRef | FakeQuery) => ("filters" in target
      ? read(`tx.query ${describeQuery(target)}`, () => runQuery(target))
      : read(`tx.get ${target.path}`, () => snapshotOf(target.path))),
    getAll: (...refs: FakeRef[]) => read(`tx.getAll ${refs.map((ref) => ref.path).join(",")}`, () => refs.map((ref) => snapshotOf(ref.path))),
  };
  const result = await fn(transaction);
  commitWrites(staged);
  return result;
}

const fakeDb = {
  collection: (name: string) => ({
    ...makeQuery({ collection: name, filters: [] }),
    doc: (id?: string) => makeDocRef(name, id),
    listDocuments: async () => {
      fakeFirebase.log.push(`list ${name}`);
      return runQuery({ collection: name, filters: [] }).docs.map((snap) => snap.ref);
    },
  }),
  getAll: async (...refs: FakeRef[]) => {
    fakeFirebase.log.push(`getAll ${refs.map((ref) => ref.path).join(",")}`);
    return refs.map((ref) => snapshotOf(ref.path));
  },
  runTransaction,
  batch: () => {
    const staged: FakeWrite[] = [];
    return { ...stagingWriter(staged), commit: async () => commitWrites(staged) };
  },
};

/** `@/server/firebase/firestore`의 `getFirestore` 대역. */
export const fakeGetFirestore = () => fakeDb;

// ── Auth ───────────────────────────────────────────────────────────

function authError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

/** Auth 메서드 하나를 기록하고, 실패가 주입돼 있으면 던진다. */
function authCall(method: string, uid: string, detail?: unknown): void {
  fakeFirebase.authCalls.push(`${method} ${uid}${detail === undefined ? "" : ` ${JSON.stringify(detail)}`}`);
  const failure = fakeFirebase.authFailures.find((candidate) => candidate.method === method && (candidate.match?.(uid, detail) ?? true));
  if (failure) throw failure.error;
}

function authUserOf(uid: string): FakeAuthUser {
  const user = fakeFirebase.authUsers.get(uid);
  if (!user) throw authError("auth/user-not-found", "There is no user record corresponding to the provided identifier.");
  return user;
}

const fakeAuth = {
  verifyIdToken: async (token: string, checkRevoked = false) => {
    fakeFirebase.checkRevoked.push(checkRevoked);
    if (token === "revoked") throw authError("auth/id-token-revoked", "The Firebase ID token has been revoked.");
    // Auth에서 사용 중지된 계정 — 폐기 확인을 켠 민감 경로만 Auth 백엔드에 물어 알아챈다(나머지는 사용자 문서가 막는다).
    if (token === "disabled" && checkRevoked) throw authError("auth/user-disabled", "The user record is disabled.");
    return { uid: token, auth_time: fakeFirebase.authTime ?? Math.floor(Date.now() / 1000) };
  },
  getUser: async (uid: string) => {
    authCall("getUser", uid);
    return { ...authUserOf(uid) };
  },
  updateUser: async (uid: string, props: Partial<FakeAuthUser> & { password?: string }) => {
    authCall("updateUser", uid, props);
    const user = authUserOf(uid);
    const { password: _password, ...rest } = props;
    fakeFirebase.authUsers.set(uid, { ...user, ...rest });
    return { ...user, ...rest };
  },
  createUser: async (props: { email: string; displayName?: string; disabled?: boolean; password?: string }) => {
    authCall("createUser", props.email);
    if ([...fakeFirebase.authUsers.values()].some((user) => user.email === props.email)) {
      throw authError("auth/email-already-exists", "The email address is already in use by another account.");
    }
    const uid = `auth-${++fakeFirebase.autoId}`;
    fakeFirebase.authUsers.set(uid, { uid, email: props.email, displayName: props.displayName, disabled: props.disabled === true });
    return { uid };
  },
  deleteUser: async (uid: string) => {
    authCall("deleteUser", uid);
    authUserOf(uid);
    fakeFirebase.authUsers.delete(uid);
  },
  listUsers: async (max: number, pageToken?: string) => {
    authCall("listUsers", pageToken ?? "-");
    const users = [...fakeFirebase.authUsers.values()];
    const start = pageToken ? Number(pageToken) : 0;
    const next = start + max;
    return { users: users.slice(start, next), pageToken: next < users.length ? String(next) : undefined };
  },
  revokeRefreshTokens: async (uid: string) => { authCall("revokeRefreshTokens", uid); },
};

/** `firebase-admin/app` 대역 — 앱이 이미 있는 것으로(자격증명 없이). */
export const fakeAppModule = { getApps: () => [{ options: {} }], initializeApp: () => ({ options: {} }), cert: () => ({}) };
/** `firebase-admin/auth` 대역. */
export const fakeAuthModule = { getAuth: () => fakeAuth };
