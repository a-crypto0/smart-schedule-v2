// tests/integration/scheduleSaveBranches.route.test.ts
// 근무 저장·삭제(POST·DELETE /api/schedules) 서버 분기 통합 테스트(A3-007) — **실제 인증 경계·실제 레이트리밋**으로 돈다.
//
// `schedules.route.test.ts`는 편집자 확인(`requireScheduleEditor`)을 스텁하고 매 테스트 레이트리밋 버킷을 지워 인가·레이트리밋을
// 볼 수 없다(A7-036). 여기서는 Firebase Auth의 토큰 확인(`verifyIdToken` — `Bearer <uid>`면 그 uid)만 가짜로 두고, 사용자 문서·점검
// 플래그·레이트리밋 버킷·근무 트랜잭션은 에뮬레이터 그대로다.
// 판정의 순서·오류 코드 표와 무작위 지문은 가짜 DB(`schedules.saveRules.test.ts`·`schedules.mutationTrace.test.ts`)가 이미 고정한다 —
// 여기서는 그 분기마다 **실제 트랜잭션**에서 한 번씩: 거부하면 근무·감사·락·게이트·신호·캐시 어느 것도 바뀌지 않고(문서 전체를 앞뒤로
// 견준다), 레이트리밋 버킷은 인증·본문 검사를 통과한 요청만 1 소비한다.
//  - 인증·인가: 역할 × 겸직(역할 순서 바꿈 포함 — 관리자·사회복지사 겸직은 관리자), 토큰 없음·폐기·사용 중지·문서 없음·역할 없음·임시 비밀번호·점검 중.
//  - 레이트리밋(60초 30회 — 사용자별 버킷), 입구(본문·없는 id), 대상자·인력 판정, 공백, staff의 담당 밖(같은 팀 포함) 근무 수정·삭제와
//    범위를 대상자 상태·인력보다 먼저 보기(설계 D3-05), staff의 지운(비활성) 담당 대상자 근무 옮기기·삭제(없는 대상자와 같은 400
//    client-not-found — 사용자 결정 2026-11-25),
//    일일 한도(시니어 하드·방문형 경고), 돌봄코치 연간 한도(전년 12/31 야간의 몫·고치는 근무 제외), 커밋 전 쓰기 상한(저장·삭제 경계 95/96건),
//    같은 근무를 동시에 두 번 지우기, 실행 취소의 전제(그 사이 바뀐 근무 되돌리기·지우기).
//
// 실행: npm run test:integration (firebase emulators:exec가 FIRESTORE_EMULATOR_HOST를 세팅).
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getApps, initializeApp } from "firebase-admin/app";

// 토큰 확인만 가짜 — 토큰 문자열이 곧 uid다. `revoked`는 SDK가 거부한 토큰(만료·폐기·위조).
vi.mock("firebase-admin/auth", () => ({
  getAuth: () => ({
    verifyIdToken: async (token: string) => {
      if (token === "revoked") throw Object.assign(new Error("The Firebase ID token has been revoked."), { code: "auth/id-token-revoked" });
      return { uid: token, auth_time: Math.floor(Date.now() / 1000) };
    },
  }),
}));

import { DELETE, POST } from "@/app/api/schedules/route";
import { getAdminDb, invalidateMaintenanceFlagCache } from "@/server/firebase/admin";
import type { Firestore } from "@/server/firebase/firestore";
import { scheduleContentKey } from "@/domain/schedule/undoPrecondition";

// 다른 통합 테스트 파일과 같은 시각에 돌아도 서로의 데이터를 지우지 않게 프로젝트를 나눈다. 실제 `getAdminDb`는 첫 앱을 쓰므로
// 이 앱이 첫 앱이어야 한다(beforeAll에서 확인).
const APP_NAME = "save-branches";
const app = getApps().find((candidate) => candidate.name === APP_NAME)
  ?? initializeApp({ projectId: "save-branches-integration" }, APP_NAME);

function db(): Firestore {
  return getAdminDb();
}

const NOW = "2026-06-01T00:00:00.000Z";
const BUCKETS = "scheduleMutationRateLimits";

/** 행위자 — uid가 곧 이름이다. 겸직은 역할 순서를 바꾼 것까지(문서에 저장된 첫 역할 `roles[0]`·`role`로 판정하면 틀린다). */
const ACTORS = {
  "admin-1": ["admin"],
  "staff-1": ["staff"],
  "coach-1": ["coach"],
  "worker-1": ["worker"],
  "admin-worker": ["admin", "worker"],
  "worker-admin": ["worker", "admin"],
  // 관리자·사회복지사 겸직(A3-001이 다루는 조합) — 관리자가 앞서야 담당 밖 대상자도 다룬다. 두 순서 모두.
  "admin-staff": ["admin", "staff"],
  "staff-admin": ["staff", "admin"],
  "staff-worker": ["staff", "worker"],
  "worker-staff": ["worker", "staff"],
  "staff-coach": ["staff", "coach"],
  "coach-worker": ["coach", "worker"],
} as const;
type Actor = keyof typeof ACTORS;
const ACTOR_IDS = Object.keys(ACTORS) as Actor[];
/** 편집자 — 관리자 역할이 있으면 관리자(담당 제약 없음), 아니면 사회복지사(담당 대상자만). 나머지는 403 `editor-required`. */
const EDITOR_ROLE: Partial<Record<Actor, "admin" | "staff">> = {
  "admin-1": "admin", "admin-worker": "admin", "worker-admin": "admin", "admin-staff": "admin", "staff-admin": "admin",
  "staff-1": "staff", "staff-worker": "staff", "worker-staff": "staff", "staff-coach": "staff",
};
const STAFF_LIKE = ACTOR_IDS.filter((actor) => EDITOR_ROLE[actor] === "staff");

type Body = { success?: boolean; error?: string; affectedMonths?: string[] };

async function send(method: "POST" | "DELETE", body: unknown, actor: string | null = "admin-1") {
  const handler = method === "POST" ? POST : DELETE;
  const response = await handler(new NextRequest("https://example.test/api/schedules", {
    method,
    headers: { "Content-Type": "application/json", ...(actor !== null && { Authorization: `Bearer ${actor}` }) },
    body: typeof body === "string" ? body : JSON.stringify(body),
  }));
  return { status: response.status, body: await response.json() as Body };
}

const post = (items: unknown[], actor?: string | null) => send("POST", { items }, actor);
const del = (ids: string[], actor?: string | null) => send("DELETE", { ids }, actor);

const shift = (over: Record<string, unknown> = {}) => ({
  date: "2026-06-10", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "11:00", note: "", ...over,
});

/** 레이트리밋 버킷 밖의 모든 문서(경로 → 데이터) — 거부된 요청의 앞뒤가 같아야 한다. */
async function documentsOutsideBuckets(): Promise<Record<string, unknown>> {
  const documents: Record<string, unknown> = {};
  for (const collection of await db().listCollections()) {
    if (collection.id === BUCKETS) continue;
    for (const doc of (await collection.get()).docs) documents[doc.ref.path] = doc.data();
  }
  return documents;
}

/** 사용자별 버킷의 시도 수(없으면 undefined). */
async function attemptsOf(uid: string): Promise<number | undefined> {
  return (await db().collection(BUCKETS).doc(uid).get()).data()?.attempts as number | undefined;
}

async function bucketIds(): Promise<string[]> {
  return (await db().collection(BUCKETS).get()).docs.map((doc) => doc.id).sort();
}

/**
 * 거부된 요청은 버킷 밖의 어떤 문서도 바꾸지 않는다(근무·감사·락·게이트·신호·캐시). `bucket`은 그 요청이 버킷을 소비했는가 —
 * 인증·본문 검사에서 끊기면 소비하지 않고, 트랜잭션 안 판정에서 막히면 1 소비한다(시도를 센다).
 */
async function expectRejectedWithoutWrites(
  run: () => Promise<{ status: number; body: Body }>,
  expected: { status: number; error: string; bucket: "untouched" | "consumed"; uid?: string },
) {
  const uid = expected.uid ?? "admin-1";
  const before = await documentsOutsideBuckets();
  const attemptsBefore = await attemptsOf(uid);
  const bucketsBefore = await bucketIds();

  expect(await run()).toEqual({ status: expected.status, body: { error: expected.error } });

  expect(await documentsOutsideBuckets()).toEqual(before);
  if (expected.bucket === "untouched") {
    expect(await bucketIds()).toEqual(bucketsBefore);
    expect(await attemptsOf(uid)).toBe(attemptsBefore);
  } else {
    expect(await attemptsOf(uid)).toBe((attemptsBefore ?? 0) + 1);
  }
}

async function scheduleDocs() {
  const snap = await db().collection("schedules").get();
  return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() })) as Array<Record<string, unknown> & { id: string }>;
}

async function seedSchedule(id: string, over: Record<string, unknown> = {}) {
  const { workerId = "w1", clientId = "c1" } = over as { workerId?: string; clientId?: string };
  await db().collection("schedules").doc(id).set({
    ...shift(over), clientName: `대상자-${clientId}`, workerName: workerId === "vacant" ? "공백" : `인력-${workerId}`, hours: 2,
    createdBy: "admin-1", updatedBy: "admin-1", createdAt: NOW, updatedAt: NOW,
  });
}

/** 기본 세계 — 행위자 전원, 지원인력(w4 사용 중지), 대상자(c1·c2 담당 · c3 사회복지사 담당 밖 · c5 비활성 · cc 연간 한도), 공휴일 색인. */
async function seedWorld() {
  const batch = db().batch();
  for (const [uid, roles] of Object.entries(ACTORS)) {
    batch.set(db().collection("users").doc(uid), { name: uid, role: roles[0], roles: [...roles], isActive: true, createdAt: NOW });
  }
  const worker = (id: string, over: Record<string, unknown> = {}) => batch.set(db().collection("users").doc(id), {
    name: `인력-${id}`, role: "worker", roles: ["worker"], isActive: true, createdAt: NOW, ...over,
  });
  worker("w1");
  worker("w2");
  worker("w4", { isActive: false });
  const client = (id: string, assigned: string[], over: Record<string, unknown> = {}) => batch.set(db().collection("clients").doc(id), {
    name: `대상자-${id}`, assigneeIds: assigned, isActive: true, createdAt: NOW, ...over,
  });
  const everyone = ["w1", "w2", "w4", "coach-1", ...STAFF_LIKE];
  client("c1", everyone);
  client("c2", everyone);
  // c3: 지원인력은 담당이지만 사회복지사(겸직 포함)는 담당이 아니다.
  client("c3", ["w1", "w2"]);
  client("c5", everyone, { isActive: false });
  // cc: 돌봄코치 연간 한도 3시간.
  client("cc", ["w1", "w2"], { careCoachAnnualLimit: 3 });
  batch.set(db().collection("holidayIndex").doc("2026"), { year: "2026", dates: {}, complete: true });
  await batch.commit();
}

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("FIRESTORE_EMULATOR_HOST가 없습니다. npm run test:integration으로 실행하세요.");
  }
  // 실제 경계(`getAdminDb`)가 이 테스트의 프로젝트를 쓰는지 — 다른 앱이 먼저 있으면 다른 파일의 데이터를 지운다.
  expect(getApps()[0]).toBe(app);
});

beforeEach(async () => {
  invalidateMaintenanceFlagCache();
  for (const collection of await db().listCollections()) await db().recursiveDelete(collection);
  await seedWorld();
});

describe("인증·인가 — 실제 편집자 경계(requireScheduleEditor), 겸직은 합집합", () => {
  it.each(ACTOR_IDS)("%s", async (actor) => {
    await seedSchedule("seeded", { date: "2026-06-11" });
    const role = EDITOR_ROLE[actor];
    if (!role) {
      await expectRejectedWithoutWrites(() => post([shift()], actor), { status: 403, error: "editor-required", bucket: "untouched", uid: actor });
      await expectRejectedWithoutWrites(() => del(["seeded"], actor), { status: 403, error: "editor-required", bucket: "untouched", uid: actor });
      return;
    }
    const saved = await post([shift()], actor);
    const created = (await scheduleDocs()).find((schedule) => schedule.id !== "seeded")!;
    expect(saved).toEqual({ status: 200, body: { success: true, affectedMonths: ["2026-06"], ids: [created.id] } });
    expect(created).toMatchObject({ createdBy: actor, updatedBy: actor });
    expect(await del(["seeded"], actor)).toEqual({ status: 200, body: { success: true, affectedMonths: ["2026-06"] } });
    expect((await scheduleDocs()).map((schedule) => schedule.id)).toEqual([created.id]);
    // 저장·삭제 둘 다 같은 사용자 버킷을 소비한다. 락은 커밋에서 지워져 남지 않는다.
    expect(await attemptsOf(actor)).toBe(2);
    expect((await db().collection("scheduleMutationLocks").get()).size).toBe(0);
  });

  it("편집자 역할은 관리자가 사회복지사보다 앞선다(역할 순서와 무관) — 사회복지사 겸직은 담당 밖 대상자를 저장·삭제하지 못한다", async () => {
    await seedSchedule("c3-shift", { clientId: "c3", date: "2026-06-12" });
    for (const actor of STAFF_LIKE) {
      await expectRejectedWithoutWrites(() => post([shift({ clientId: "c3" })], actor),
        { status: 403, error: "unassigned-client", bucket: "consumed", uid: actor });
      await expectRejectedWithoutWrites(() => del(["c3-shift"], actor),
        { status: 403, error: "unassigned-client", bucket: "consumed", uid: actor });
    }
    // 관리자 겸직은 담당이 없어도 c3을 저장·삭제한다 — 사회복지사를 함께 가진 계정(두 순서)이 사회복지사로 판정되면 여기서 403이다.
    const ADMIN_DAYS = [["admin-worker", 13], ["worker-admin", 14], ["admin-staff", 15], ["staff-admin", 16]] as const;
    for (const [actor, day] of ADMIN_DAYS) {
      await seedSchedule(`c3-by-${actor}`, { clientId: "c3", date: `2026-06-${day + 10}` });
      expect(await post([shift({ clientId: "c3", date: `2026-06-${day}` })], actor))
        .toEqual({ status: 200, body: { success: true, affectedMonths: ["2026-06"], ids: [expect.any(String)] } });
      expect(await del([`c3-by-${actor}`], actor)).toEqual({ status: 200, body: { success: true, affectedMonths: ["2026-06"] } });
    }
    expect(await del(["c3-shift"], "worker-admin")).toMatchObject({ status: 200 });
    expect((await scheduleDocs()).map((schedule) => [schedule.date, schedule.createdBy]).sort()).toEqual([
      ["2026-06-13", "admin-worker"], ["2026-06-14", "worker-admin"], ["2026-06-15", "admin-staff"], ["2026-06-16", "staff-admin"],
    ]);
  });

  it.each([
    ["토큰 없음", null, {}, false, 401, "missing-token"],
    ["폐기·위조된 토큰", "revoked", {}, false, 401, "invalid-token"],
    ["사용 중지 계정", "staff-1", { isActive: false }, false, 403, "active-user-required"],
    ["사용자 문서 없음", "staff-1", null, false, 403, "active-user-required"],
    ["역할 없는 문서", "staff-1", { roles: [], role: "unknown" }, false, 403, "active-user-required"],
    ["임시 비밀번호", "staff-1", { mustChangePassword: true }, false, 403, "must-change-password"],
    ["데이터 초기화(점검) 중", "staff-1", {}, true, 503, "maintenance-mode"],
  ] as const)("%s이면 저장·삭제 모두 막고 아무것도 쓰지 않는다(버킷도)", async (_label, actor, userOver, maintenance, status, error) => {
    await seedSchedule("seeded");
    if (userOver === null) await db().collection("users").doc("staff-1").delete();
    else if (Object.keys(userOver).length > 0) await db().collection("users").doc("staff-1").set(userOver, { merge: true });
    if (maintenance) await db().collection("systemOperations").doc("data-reset").set({ status: "running", updatedAt: new Date().toISOString() });

    await expectRejectedWithoutWrites(() => post([shift({ startTime: "13:00", endTime: "14:00" })], actor),
      { status, error, bucket: "untouched", uid: actor ?? "staff-1" });
    await expectRejectedWithoutWrites(() => del(["seeded"], actor), { status, error, bucket: "untouched", uid: actor ?? "staff-1" });
  });
});

describe("레이트리밋 — 실제 버킷(사용자별 60초 30회)", () => {
  async function fillBucket(uid: string, windowStartAt: string) {
    await db().collection(BUCKETS).doc(uid).set({ windowStartAt, attempts: 30, updatedAt: windowStartAt, updatedBy: uid });
  }

  it("창 안에서 30회를 채우면 저장·삭제 모두 429 — 근무·버킷 모두 그대로", async () => {
    await seedSchedule("seeded");
    await fillBucket("admin-1", new Date().toISOString());
    const bucketBefore = (await db().collection(BUCKETS).doc("admin-1").get()).data();

    await expectRejectedWithoutWrites(() => post([shift({ startTime: "13:00", endTime: "14:00" })]),
      { status: 429, error: "schedule-rate-limit-exceeded", bucket: "untouched" });
    await expectRejectedWithoutWrites(() => del(["seeded"]), { status: 429, error: "schedule-rate-limit-exceeded", bucket: "untouched" });
    expect((await db().collection(BUCKETS).doc("admin-1").get()).data()).toEqual(bucketBefore);
  });

  it("다른 사용자의 버킷은 막지 않고, 창이 지나면 새 창을 연다", async () => {
    await fillBucket("staff-1", new Date().toISOString());
    expect((await post([shift()])).status).toBe(200);
    expect(await attemptsOf("staff-1")).toBe(30);

    await fillBucket("admin-1", new Date(Date.now() - 61_000).toISOString());
    expect((await post([shift({ startTime: "13:00", endTime: "14:00" })])).status).toBe(200);
    expect(await attemptsOf("admin-1")).toBe(1);
  });

  it("시도를 센다 — 판정에서 막힌 저장·삭제도 1회, 인증·본문에서 끊긴 요청은 세지 않는다", async () => {
    expect((await post([shift()])).status).toBe(200);
    expect((await post([shift({ clientId: "c2", startTime: "10:00", endTime: "12:00" })])).body).toEqual({ error: "schedule-overlap" });
    expect(await del(["missing"])).toEqual({ status: 400, body: { error: "schedule-not-found" } });
    expect(await attemptsOf("admin-1")).toBe(3);

    expect((await send("POST", "{not json")).body).toEqual({ error: "invalid-json" });
    expect((await post([shift()], "coach-1")).status).toBe(403);
    expect(await attemptsOf("admin-1")).toBe(3);
    expect(await bucketIds()).toEqual(["admin-1"]);
  });
});

describe("입구 — 본문·id", () => {
  it.each([
    { label: "JSON이 아닌 본문", body: "{not json", status: 400, error: "invalid-json" },
    { label: "객체가 아닌 본문(배열)", body: "[]", status: 400, error: "invalid-json" },
    { label: "항목 없음", body: { items: [] }, status: 400, error: "invalid-schedule-batch-size" },
    { label: "쓰기 계약 위반(서비스 이름)", body: { items: [shift({ service: "없는서비스" })] }, status: 400, error: "invalid-schedule-input" },
    { label: "잘못된 id 모양", body: { items: [shift({ id: "a/b" })] }, status: 400, error: "invalid-schedule-input" },
    { label: "시간 방향(자정 넘김 표시 없이 역순)", body: { items: [shift({ startTime: "12:00", endTime: "09:00" })] }, status: 400,
      error: "invalid-time-range" },
    { label: "본문 512 KiB 초과", body: { items: [shift({ note: "가".repeat(200_000) })] }, status: 413, error: "request-too-large" },
  ])("$label → $status $error, 레이트리밋 버킷도 쓰지 않는다", async ({ body, status, error }) => {
    await expectRejectedWithoutWrites(() => send("POST", body), { status, error, bucket: "untouched" });
  });

  it("없는 근무 id로 수정하면 400 schedule-not-found — 그 id로 새 문서를 만들지 않는다(upsert 아님)", async () => {
    await expectRejectedWithoutWrites(() => post([shift({ id: "ghost" })]), { status: 400, error: "schedule-not-found", bucket: "consumed" });
    // 있는 근무와 함께 보내도 전체가 거부된다(원자성).
    await seedSchedule("real");
    await expectRejectedWithoutWrites(() => post([shift({ id: "real", startTime: "13:00", endTime: "14:00" }), shift({ id: "ghost", date: "2026-06-12" })]),
      { status: 400, error: "schedule-not-found", bucket: "consumed" });
    expect((await db().collection("schedules").doc("ghost").get()).exists).toBe(false);
  });
});

// 실행 취소의 전제(`domain/schedule/undoPrecondition.ts`) — 되돌릴 근무를 그 사이 누가 고쳤으면 실제 트랜잭션에서도 아무것도 바꾸지 않는다.
describe("실행 취소의 전제 — 그 사이 누가 고쳤으면 409 schedule-changed-since-edit", () => {
  const written = shift();
  const undo = (over: Record<string, unknown> = {}) => shift({ id: "e1", endTime: "10:00", undo: true, ifCurrent: scheduleContentKey(written), ...over });

  it("되돌리기 — 고친 모습이 그대로면 저장하고, 누가 바꿨으면 거부한다", async () => {
    await seedSchedule("e1", { endTime: "12:00" });
    await expectRejectedWithoutWrites(() => post([undo()]), { status: 409, error: "schedule-changed-since-edit", bucket: "consumed" });

    await seedSchedule("e1");
    expect((await post([undo()])).status).toBe(200);
    expect((await db().collection("schedules").doc("e1").get()).data()).toMatchObject({ endTime: "10:00" });
  });

  it("복사로 만든 근무 지우기 — 누가 바꿨으면 지우지 않는다", async () => {
    await seedSchedule("e1", { workerId: "w2" });
    await expectRejectedWithoutWrites(
      () => send("DELETE", { ids: ["e1"], ifCurrent: { e1: scheduleContentKey(written) } }),
      { status: 409, error: "schedule-changed-since-edit", bucket: "consumed" },
    );
    expect((await db().collection("schedules").doc("e1").get()).exists).toBe(true);
  });

  it("사회복지사의 담당 밖 근무는 견주지 않고 403 — 내용을 키로 짐작해 볼 수 없다", async () => {
    await seedSchedule("e1", { clientId: "c3" });
    await expectRejectedWithoutWrites(
      () => post([undo({ clientId: "c3", ifCurrent: "[\"짐작\"]" })], "staff-1"),
      { status: 403, error: "unassigned-client", bucket: "consumed", uid: "staff-1" },
    );
  });
});

describe("대상자·인력 판정 — 실제 문서로", () => {
  it.each([
    { label: "비활성(지운) 대상자", item: shift({ clientId: "c5" }), status: 409, error: "inactive-client" },
    { label: "대상자 문서 없음", item: shift({ clientId: "c-none" }), status: 409, error: "inactive-client" },
    { label: "인력 문서 없음", item: shift({ workerId: "w-none" }), status: 400, error: "invalid-assignment" },
    { label: "사용 중지된 인력", item: shift({ workerId: "w4" }), status: 400, error: "invalid-assignment" },
    { label: "지원인력 역할이 없는 계정(주거코치만)", item: shift({ workerId: "coach-1" }), status: 400, error: "invalid-assignment" },
  ])("$label → $status $error", async ({ item, status, error }) => {
    await expectRejectedWithoutWrites(() => post([item]), { status, error, bucket: "consumed" });
  });

  it("공백은 인력 문서 없이 저장하고 인력 축 겹침을 보지 않는다 — 대상자 축은 본다", async () => {
    expect((await post([shift({ workerId: "vacant" })])).status).toBe(200);
    expect((await post([shift({ workerId: "vacant", clientId: "c2" })])).status).toBe(200);
    expect((await scheduleDocs()).map((schedule) => [schedule.clientId, schedule.workerName]).sort())
      .toEqual([["c1", "공백"], ["c2", "공백"]]);
    expect((await db().collection("users").doc("vacant").get()).exists).toBe(false);

    await expectRejectedWithoutWrites(() => post([shift({ workerId: "vacant", startTime: "10:00", endTime: "12:00" })]),
      { status: 409, error: "schedule-overlap", bucket: "consumed" });
  });
});

describe("staff — 담당 밖 대상자의 근무를 고치거나 지우지 못한다", () => {
  beforeEach(async () => {
    await seedSchedule("own", { clientId: "c1" });
    await seedSchedule("other", { clientId: "c3", date: "2026-06-12" });
  });

  it("수정 — 담당 대상자로 옮겨도 원래 대상자가 담당 밖이면, 담당 근무를 담당 밖으로 옮겨도 403", async () => {
    await expectRejectedWithoutWrites(() => post([shift({ id: "other", clientId: "c1", date: "2026-06-12" })], "staff-1"),
      { status: 403, error: "unassigned-client", bucket: "consumed", uid: "staff-1" });
    await expectRejectedWithoutWrites(() => post([shift({ id: "own", clientId: "c3" })], "staff-1"),
      { status: 403, error: "unassigned-client", bucket: "consumed", uid: "staff-1" });
    expect((await post([shift({ id: "own", startTime: "13:00", endTime: "15:00" })], "staff-1")).status).toBe(200);
  });

  it("삭제 — 담당 밖 근무는 403, 담당 근무와 섞어 보내도 전체를 거부한다", async () => {
    await expectRejectedWithoutWrites(() => del(["other"], "staff-1"),
      { status: 403, error: "unassigned-client", bucket: "consumed", uid: "staff-1" });
    await expectRejectedWithoutWrites(() => del(["own", "other"], "staff-1"),
      { status: 403, error: "unassigned-client", bucket: "consumed", uid: "staff-1" });
    expect((await del(["own"], "staff-1")).status).toBe(200);
    expect((await scheduleDocs()).map((schedule) => schedule.id)).toEqual(["other"]);
  });

  // 읽기는 담당 ∪ 팀이지만 쓰기는 담당만이다 — 담당 밖 대상자가 늘 다른 팀이면 쓰기 판정을 팀으로 넓혀도 테스트가 모른다(설계 D3-05).
  it("같은 팀이지만 담당이 아닌 대상자도 403 — 만들기·옮기기·지우기", async () => {
    await db().collection("users").doc("staff-1").set({ team: "1팀" }, { merge: true });
    await db().collection("clients").doc("ct").set({ name: "대상자-ct", team: "1팀", assigneeIds: ["w1", "w2"], isActive: true, createdAt: NOW });
    await seedSchedule("same-team", { clientId: "ct", date: "2026-06-13" });
    await expectRejectedWithoutWrites(() => post([shift({ clientId: "ct", date: "2026-06-14" })], "staff-1"),
      { status: 403, error: "unassigned-client", bucket: "consumed", uid: "staff-1" });
    await expectRejectedWithoutWrites(() => post([shift({ id: "same-team", clientId: "c1", date: "2026-06-13" })], "staff-1"),
      { status: 403, error: "unassigned-client", bucket: "consumed", uid: "staff-1" });
    await expectRejectedWithoutWrites(() => del(["same-team"], "staff-1"),
      { status: 403, error: "unassigned-client", bucket: "consumed", uid: "staff-1" });
  });

  // 범위 밖 id로 그 대상자가 활성인지·인력이 담당인지 알 수 없다(설계 D3-05) — 관리자는 예전 순서 그대로.
  it("범위를 대상자 상태·인력 배정보다 먼저 본다 — 범위 밖이면 늘 403", async () => {
    for (const item of [shift({ clientId: "c3", workerId: "w4" }), shift({ clientId: "c-none" }), shift({ id: "other", clientId: "c1", date: "2026-06-12", workerId: "w4" })]) {
      await expectRejectedWithoutWrites(() => post([item], "staff-1"),
        { status: 403, error: "unassigned-client", bucket: "consumed", uid: "staff-1" });
    }
    await expectRejectedWithoutWrites(() => post([shift({ clientId: "c3", workerId: "w4" })]),
      { status: 400, error: "invalid-assignment", bucket: "consumed" });
  });
});

// 사용자 결정 2026-11-25 — 사회복지사에게 지운(비활성) 담당 대상자(c5)는 없는 대상자다 — 그 근무를 옮기거나 지우면 400 client-not-found
// (이 경로는 *-not-found를 400으로 낸다). 담당 밖(c6)·문서 없는 대상자(c-none)는 범위 밖이라 403이다(설계 D3-05). 관리자는 옮기고 지운다.
describe("staff — 지운 담당 대상자의 근무는 없는 대상자의 근무와 같다", () => {
  const GONE = [
    ["gone", "2026-06-12", 400, "client-not-found"],
    ["gone-other", "2026-06-13", 403, "unassigned-client"],
    ["orphan", "2026-06-14", 403, "unassigned-client"],
  ] as const;

  beforeEach(async () => {
    await db().collection("clients").doc("c6").set({ name: "대상자-c6", assigneeIds: ["w1"], isActive: false, createdAt: NOW });
    await seedSchedule("own", { clientId: "c1" });
    await seedSchedule("gone", { clientId: "c5", date: "2026-06-12" });
    await seedSchedule("gone-other", { clientId: "c6", date: "2026-06-13" });
    await seedSchedule("orphan", { clientId: "c-none", date: "2026-06-14" });
  });

  it.each(GONE)("%s를 담당 대상자로 옮기면 %i %s — 아무것도 쓰지 않는다", async (id, date, status, error) => {
    await expectRejectedWithoutWrites(() => post([shift({ id, clientId: "c1", date })], "staff-1"),
      { status, error, bucket: "consumed", uid: "staff-1" });
  });

  it.each(GONE)("%s를 지우면 %i %s — 함께 보낸 담당 근무도 지우지 않는다", async (id, _date, status, error) => {
    await expectRejectedWithoutWrites(() => del([id], "staff-1"),
      { status, error, bucket: "consumed", uid: "staff-1" });
    await expectRejectedWithoutWrites(() => del(["own", id], "staff-1"),
      { status, error, bucket: "consumed", uid: "staff-1" });
  });

  it("그 대상자 그대로 고치면 누구나 409 inactive-client — 지운 대상자에게 저장이다", async () => {
    for (const actor of ["staff-1", "admin-1"]) {
      await expectRejectedWithoutWrites(() => post([shift({ id: "gone", clientId: "c5", date: "2026-06-12", endTime: "12:00" })], actor),
        { status: 409, error: "inactive-client", bucket: "consumed", uid: actor });
    }
  });

  it("관리자는 옮기고 지운다(정리는 관리자 몫)", async () => {
    expect((await post([shift({ id: "gone", clientId: "c1", date: "2026-06-12" })])).status).toBe(200);
    expect((await del(["gone-other", "orphan"])).status).toBe(200);
    expect((await scheduleDocs()).map((schedule) => [schedule.id, schedule.clientId]).sort()).toEqual([["gone", "c1"], ["own", "c1"]]);
  });
});

describe("한도 — 일일(시니어 하드·방문형 경고)·돌봄코치 연간", () => {
  it("시니어는 같은 근무자의 하루 3시간을 넘기면 409 daily-limit-exceeded(대상자가 달라도)", async () => {
    expect((await post([shift({ service: "시니어" })])).status).toBe(200);
    await expectRejectedWithoutWrites(() => post([shift({ service: "시니어", clientId: "c2", startTime: "13:00", endTime: "15:00" })]),
      { status: 409, error: "daily-limit-exceeded", bucket: "consumed" });
    // 다른 근무자는 합산하지 않는다.
    expect((await post([shift({ service: "시니어", clientId: "c2", workerId: "w2", startTime: "13:00", endTime: "15:00" })])).status).toBe(200);
  });

  it("방문형(활동지원)은 하루 12시간을 넘겨도 저장하고 경고 표시를 남긴다", async () => {
    expect((await post([shift({ startTime: "00:00", endTime: "10:00" })])).status).toBe(200);
    expect((await post([shift({ clientId: "c2", startTime: "13:00", endTime: "16:00" })])).status).toBe(200);
    const warned = (await scheduleDocs()).find((schedule) => schedule.clientId === "c2")!;
    expect(warned.hasWarning).toBe(true);
  });

  it("돌봄코치 연간 한도 — 전년 12/31 야간의 올해 몫까지 세고, 넘치면 409 annual-limit-exceeded", async () => {
    // 2025-12-31 23:00 ~ 2026-01-01 01:00 — 2026년 몫 1시간. 한도 3시간 중 1시간을 쓴다.
    expect((await post([shift({ clientId: "cc", service: "돌봄코치", date: "2025-12-31", startTime: "23:00", endTime: "01:00", isOvernightEnd: true })]))
      .status).toBe(200);
    expect((await post([shift({ clientId: "cc", service: "돌봄코치", date: "2026-03-02", startTime: "09:00", endTime: "10:00" })])).status).toBe(200);

    // 2026년 사용 2시간 + 2시간 = 4시간 > 3시간 — 인력이 달라도 대상자의 연간 풀이다.
    await expectRejectedWithoutWrites(
      () => post([shift({ clientId: "cc", service: "돌봄코치", workerId: "w2", date: "2026-06-10", startTime: "09:00", endTime: "11:00" })]),
      { status: 409, error: "annual-limit-exceeded", bucket: "consumed" },
    );
    // 정확히 한도까지는 저장한다.
    expect((await post([shift({ clientId: "cc", service: "돌봄코치", workerId: "w2", date: "2026-06-10", startTime: "09:00", endTime: "10:00" })]))
      .status).toBe(200);
  });

  it("돌봄코치 연간 한도 — 고치는 근무는 풀에서 빼고 센다", async () => {
    expect((await post([shift({ clientId: "cc", service: "돌봄코치", date: "2026-03-02", startTime: "09:00", endTime: "11:00" })])).status).toBe(200);
    expect((await post([shift({ clientId: "cc", service: "돌봄코치", date: "2026-03-05", startTime: "09:00", endTime: "10:00" })])).status).toBe(200);
    const moving = (await scheduleDocs()).find((schedule) => schedule.date === "2026-03-02")!;

    // 3/2의 2시간을 3/20 2시간으로 옮긴다 — 자기 자신을 빼면 3시간, 빼지 않으면 5시간.
    expect(await post([shift({ id: moving.id, clientId: "cc", service: "돌봄코치", date: "2026-03-20", startTime: "09:00", endTime: "11:00" })]))
      .toEqual({ status: 200, body: { success: true, affectedMonths: ["2026-03"], ids: [moving.id] } });
    await expectRejectedWithoutWrites(
      () => post([shift({ id: moving.id, clientId: "cc", service: "돌봄코치", date: "2026-03-20", startTime: "09:00", endTime: "12:00" })]),
      { status: 409, error: "annual-limit-exceeded", bucket: "consumed" },
    );
  });
});

describe("커밋 전 쓰기 상한(480) — 넘기 전에 409 schedule-batch-writes-exceeded", () => {
  // 같은 날 대상자·인력이 모두 다른 N건의 쓰기 = 근무·감사 2N + 날짜 락 1 + 조직 월 게이트 1 + 근무자 월 게이트 N + 대상자 월 게이트 N
  // + 달력 신호 N = 5N + 2. 95건 = 477(저장), 96건 = 482(거부). 삭제도 같은 식이다(지우기·감사 2N — 식은 라우트마다 따로, A3-022).
  async function seedBatchWorld(count: number) {
    const batch = db().batch();
    for (let index = 0; index < count; index += 1) {
      batch.set(db().collection("users").doc(`bw${index}`), { name: `인력-${index}`, role: "worker", roles: ["worker"], isActive: true, createdAt: NOW });
      batch.set(db().collection("clients").doc(`bc${index}`), { name: `대상자-${index}`, assigneeIds: [`bw${index}`], isActive: true, createdAt: NOW });
    }
    await batch.commit();
    return Array.from({ length: count }, (_, index) => shift({ clientId: `bc${index}`, workerId: `bw${index}` }));
  }

  it("96건은 아무것도 쓰지 않고 거부, 95건은 저장한다", async () => {
    const items = await seedBatchWorld(96);
    await expectRejectedWithoutWrites(() => post(items), { status: 409, error: "schedule-batch-writes-exceeded", bucket: "consumed" });

    const saved = await post(items.slice(0, 95));
    const savedIds = (await db().collection("schedules").get()).docs.map((doc) => doc.id);
    expect(savedIds).toHaveLength(95);
    // 응답의 id는 받은 항목 순서다 — 집합으로 맞춘다(문서 목록은 id 순).
    expect(saved).toEqual({ status: 200, body: { success: true, affectedMonths: ["2026-06"], ids: expect.any(Array) } });
    expect([...(saved.body as { ids: string[] }).ids].sort()).toEqual([...savedIds].sort());
    expect((await db().collection("auditLogs").get()).size).toBe(95);
    expect((await db().collection("scheduleMutationLocks").get()).size).toBe(0);
  });

  it("삭제도 96건은 아무것도 지우지 않고 거부, 95건은 지운다 — 상한을 넘긴 커밋이 500으로 나가지 않는다", async () => {
    const items = await seedBatchWorld(96);
    const batch = db().batch();
    items.forEach((item, index) => batch.set(db().collection("schedules").doc(`bd${index}`), {
      ...item, clientName: `대상자-${index}`, workerName: `인력-${index}`, hours: 2,
      createdBy: "admin-1", updatedBy: "admin-1", createdAt: NOW, updatedAt: NOW,
    }));
    await batch.commit();
    const ids = items.map((_, index) => `bd${index}`);

    await expectRejectedWithoutWrites(() => del(ids), { status: 409, error: "schedule-batch-writes-exceeded", bucket: "consumed" });

    expect(await del(ids.slice(0, 95))).toEqual({ status: 200, body: { success: true, affectedMonths: ["2026-06"] } });
    expect((await scheduleDocs()).map((schedule) => schedule.id)).toEqual(["bd95"]);
    expect((await db().collection("auditLogs").where("action", "==", "schedule.delete").get()).size).toBe(95);
    expect((await db().collection("scheduleMutationLocks").get()).size).toBe(0);
  });
});

describe("동시 — 같은 근무를 두 번 지우기", () => {
  it("함께 보내도 하나만 지운다 — 다른 쪽은 schedule-not-found(또는 경합 소진 schedule-busy), 감사·신호는 한 번", async () => {
    expect((await post([shift()])).status).toBe(200);
    const [created] = await scheduleDocs();

    // 사용자를 나눠 레이트리밋 버킷이 아니라 근무 문서에서 부딪히게 한다.
    const results = await Promise.all([del([created.id]), del([created.id], "admin-worker")]);

    expect(results.filter((result) => result.status === 200)).toHaveLength(1);
    const loser = results.find((result) => result.status !== 200)!;
    expect([{ status: 400, body: { error: "schedule-not-found" } }, { status: 409, body: { error: "schedule-busy" } }]).toContainEqual(loser);
    expect(await scheduleDocs()).toEqual([]);
    expect((await db().collection("auditLogs").where("action", "==", "schedule.delete").get()).size).toBe(1);
    // 저장 1 + 삭제 1 — 진 쪽이 신호를 또 올리면 화면이 한 번 더 받는다.
    expect((await db().collection("scheduleVersions").doc("c1").get()).data()).toMatchObject({ version: 2, months: { "2026-06": 2 } });
  });
});
