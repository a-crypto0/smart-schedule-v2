// src/server/routes/schedules/check.test.ts
// POST /api/schedules/check(근무 저장 사전 판정 — 3-4 3-b · 계획 5.3)의 라우트 테스트. DB는 메모리 가짜(`scheduleRouteFakeDb.ts`)다.
//  - 저장(POST /api/schedules)과 **같은 읽기(락만 빼고)·같은 판정** — 무작위 저장 요청 400개(`randomSaveRequest`, 저장 지문과 같은 생성기)로
//    두 라우트를 같은 세계에 대고 읽기 기록과 결과 코드를 대조한다.
//  - 쓰지 않는다 — 읽기 전용 트랜잭션, 커밋된 쓰기 0, 락을 읽지 않는다, 저장 레이트리밋 버킷을 쓰지 않는다.
//  - 응답은 화면 문구 값만 — 사회복지사가 볼 수 없는 대상자의 근무와 겹쳐도 대상자 id·이름·메모가 나가지 않는다.
//  - 입구는 저장과 같다 — 인증 거부·본문 검사·레이트리밋은 저장과 같은 코드·상태.
// 에뮬레이터로 도는 같은 라우트 테스트는 `tests/integration/scheduleCheck.route.test.ts`.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const limits = vi.hoisted(() => ({ scoped: [] as Array<{ scope: string; uid: string; options: unknown }>, mutation: 0, reject: false }));

vi.mock("@/server/firebase/admin", async () => (await import("@/server/schedules/scheduleRouteFakeDb")).fakeAdminModule());
vi.mock("@/server/security/rateLimit", () => ({
  consumeMutationRateLimit: async () => { limits.mutation += 1; },
  consumeScopedRateLimit: async (_db: unknown, scope: string, uid: string, _now: string, options: unknown) => {
    limits.scoped.push({ scope, uid, options });
    if (limits.reject) throw new Error("rate-limit-exceeded");
  },
}));

import { POST as check, SCHEDULE_CHECK_RATE_LIMIT } from "./check";
import { POST as save } from "../schedules";
import { randomSaveRequest, routeFake, seedSchedule, seedWorld, seeded, type Shift } from "@/server/schedules/scheduleRouteFakeDb";

type Body = Record<string, unknown> & { error?: string };

async function send(handler: (request: NextRequest) => Promise<Response>, body: unknown, authorization = "Bearer admin-1") {
  const response = await handler(new NextRequest("https://example.test/api/schedules/check", {
    method: "POST",
    headers: { Authorization: authorization, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
  return { status: response.status, body: await response.json() as Body };
}

const item = (shift: Shift & { id?: string }) => ({ note: "", ...shift });
const auth = (editor: "admin" | "staff") => (editor === "staff" ? "Bearer staff-1" : "Bearer admin-1");
const isLockRead = (read: (typeof routeFake.reads)[number]) => "getAll" in read && read.getAll.every((path) => path.startsWith("scheduleMutationLocks/"));
/** 저장만 하는 마지막 읽기 — 대상자-월 캐시 write-through의 캐시 문서·게이트(`clientMonthWriteThrough.ts`). 판정 뒤라 사전 판정에는 없다. */
const isWriteThroughRead = (read: (typeof routeFake.reads)[number]) => "getAll" in read
  && read.getAll.every((path) => path.startsWith("reportCaches/clientMonth-") || path.startsWith("reportSources/schedulesClient-"));

/** 판정이 막은 코드 — 사전 판정은 200 `{ ok: false }`로, 저장은 오류 응답으로 낸다. 그 밖의 오류(본문·수정 대상 없음)는 둘 다 오류 응답이다. */
const JUDGMENT_CODES = new Set([
  "inactive-client", "invalid-assignment", "unassigned-client", "client-not-found", "schedule-overlap", "pair-support-capacity-exceeded",
  "daily-limit-exceeded", "invalid-client-limit", "annual-limit-exceeded",
]);

/**
 * 사전 판정 응답의 **키 허용 목록**(A3-006) — 화면 문구에 쓰는 값만(`scheduleCheckOutcome`). 판정 세부(`details`)에는 겹친 근무·
 * 대상자가 들어 있어, 통째로 실으면 담당 밖 근무의 대상자 id·메모가 나간다. 판정 쪽 필드가 늘어도 응답은 늘지 않아야 한다.
 */
const FAILURE_KEYS: Record<string, readonly string[]> = {
  "inactive-client": [],
  "unassigned-client": [],
  "invalid-client-limit": [],
  "invalid-assignment": ["reason"],
  "schedule-overlap": ["axis", "message"],
  "pair-support-capacity-exceeded": ["message"],
  "daily-limit-exceeded": ["addedHours", "limitHours", "usedHours"],
  "annual-limit-exceeded": ["limitHours", "remainingHours"],
};
const AMOUNT_KEYS = ["addedHours", "limitHours", "usedHours"];
const keysOf = (value: unknown) => Object.keys(value as object).sort();

/** 응답 모양을 확인하고 막힌 코드(통과면 `ok`, 요청 오류면 `error:<코드>`)를 돌려준다. */
function expectAllowedShape(body: Body, label: string): string {
  if (body.ok === true) {
    expect(keysOf(body), label).toEqual(["items", "ok"]);
    for (const row of body.items as Array<Record<string, unknown>>) {
      // 서버 사전 판정은 배정 불가를 경고로 넘기지 않는다(`assignmentIssue`는 시나리오 화면 판정만).
      expect(keysOf(row), label).toEqual(["dailyLimitExcess", "hasWarning"]);
      if (row.dailyLimitExcess !== null) expect(keysOf(row.dailyLimitExcess), label).toEqual(AMOUNT_KEYS);
    }
    return "ok";
  }
  if (body.ok === false) {
    const failure = body.failure as { code: string };
    expect(keysOf(body), label).toEqual(["failure", "index", "ok"]);
    expect(FAILURE_KEYS, label).toHaveProperty([failure.code]);
    expect(keysOf(failure), label).toEqual(["code", ...FAILURE_KEYS[failure.code]].sort());
    return failure.code;
  }
  expect(keysOf(body), label).toEqual(["error"]);
  return `error:${body.error}`;
}

beforeEach(() => {
  seedWorld();
  limits.scoped = [];
  limits.mutation = 0;
  limits.reject = false;
});

describe("저장과 같은 읽기·같은 판정 — 무작위 저장 요청 400개", () => {
  it("읽기 기록은 저장에서 락 읽기와 (판정을 통과한 저장의 마지막) write-through 읽기를 뺀 것과 같고, 저장이 막은 요청은 사전 판정도 같은 코드로 막는다", async () => {
    const random = seeded(20261120);
    const tally = { passed: 0, blocked: 0, requestErrors: 0 };
    const shapes = new Set<string>();
    for (let run = 0; run < 400; run += 1) {
      const { items, editor } = randomSaveRequest(random);
      const world = new Map(routeFake.docs);

      routeFake.reads.length = 0;
      routeFake.committed.length = 0;
      routeFake.readOnlyTransactions = 0;
      const dry = await send(check, { items }, auth(editor));
      const dryReads = [...routeFake.reads];
      shapes.add(expectAllowedShape(dry.body, `요청 ${run} 응답 모양`));
      expect(routeFake.committed, `요청 ${run}`).toEqual([]);
      // 본문 검사에서 막히면 트랜잭션을 열지 않는다 — 열었다면 읽기 전용 하나.
      expect(routeFake.readOnlyTransactions, `요청 ${run}`).toBe(dryReads.length > 0 ? 1 : 0);

      routeFake.docs = new Map(world);
      routeFake.reads.length = 0;
      routeFake.committed.length = 0;
      const real = await send(save, { items }, auth(editor));
      const writeThroughAt = routeFake.reads.findIndex(isWriteThroughRead);
      // write-through 읽기는 판정을 통과한 뒤의 마지막 읽기다 — 그 뒤에 다른 읽기가 없다.
      if (writeThroughAt >= 0) expect(routeFake.reads.slice(writeThroughAt).every(isWriteThroughRead), `요청 ${run}`).toBe(true);
      expect(dryReads, `요청 ${run} 읽기`).toEqual(routeFake.reads.filter((read) => !isLockRead(read) && !isWriteThroughRead(read)));

      if (real.status === 200) {
        tally.passed += 1;
        expect(dry, `요청 ${run}`).toMatchObject({ status: 200, body: { ok: true } });
        expect((dry.body.items as unknown[]).length).toBe(items.length);
      } else if (JUDGMENT_CODES.has(real.body.error!)) {
        tally.blocked += 1;
        expect(dry.status, `요청 ${run}`).toBe(200);
        expect(dry.body, `요청 ${run}`).toMatchObject({ ok: false, failure: { code: real.body.error } });
      } else {
        tally.requestErrors += 1;
        expect(dry, `요청 ${run}`).toEqual({ status: real.status, body: real.body });
      }
    }
    // 갈래마다 표본이 있다(본문 오류는 아래 '입구' 표가 본다). 지금: 통과 75 · 막힘 325.
    expect(tally.passed).toBeGreaterThan(50);
    expect(tally.blocked).toBeGreaterThan(200);
    // 응답 모양 허용 목록이 판정 코드마다 한 번 이상 시험됐다(통과 포함).
    expect([...shapes].filter((shape) => !shape.startsWith("error:")).sort()).toEqual(["ok", ...Object.keys(FAILURE_KEYS)].sort());
  }, 60_000);
});

describe("쓰지 않는다", () => {
  it("통과해도 읽기 전용 트랜잭션 하나 — 커밋된 쓰기 0, 락을 읽지 않고, 저장 레이트리밋 대신 사전 판정 버킷", async () => {
    const result = await send(check, { items: [item({ clientId: "c1", workerId: "w1", service: "활동지원", date: "2026-12-30", startTime: "09:00", endTime: "11:00" })] }, "Bearer staff-1");

    expect(result).toEqual({ status: 200, body: { ok: true, items: [{ hasWarning: false, dailyLimitExcess: null }] } });
    expect(routeFake.readOnlyTransactions).toBe(1);
    expect(routeFake.committed).toEqual([]);
    expect(routeFake.reads.some(isLockRead)).toBe(false);
    expect(limits.mutation).toBe(0);
    expect(limits.scoped).toEqual([{ scope: "schedule-check", uid: "staff-1", options: SCHEDULE_CHECK_RATE_LIMIT }]);
  });

  it("2인 동시 지원 짝을 먼저 넣은 묶음 — 항목마다 결과, 짝 문서도 고치지 않는다", async () => {
    seedSchedule("e1", { clientId: "c1", workerId: "w2", service: "활동지원", date: "2026-12-30", startTime: "09:00", endTime: "11:00" });
    const partner = item({ id: "e1", clientId: "c1", workerId: "w2", service: "활동지원", date: "2026-12-30", startTime: "09:00", endTime: "11:00", pairSupport: true });
    const main = item({ clientId: "c1", workerId: "w1", service: "활동지원", date: "2026-12-30", startTime: "09:00", endTime: "11:00", pairSupport: true });

    const result = await send(check, { items: [partner, main] }, "Bearer staff-1");

    expect(result.body).toEqual({ ok: true, items: [{ hasWarning: false, dailyLimitExcess: null }, { hasWarning: false, dailyLimitExcess: null }] });
    expect(routeFake.committed).toEqual([]);
    expect(routeFake.docs.get("schedules/e1")?.pairSupport).toBeUndefined();
  });
});

describe("응답은 화면 문구 값만 — 볼 수 없는 근무와 겹쳐도", () => {
  beforeEach(() => {
    // c3는 사회복지사(staff-1)의 담당이 아니다 — 같은 인력 w1의 c3 근무에 메모가 있다.
    seedSchedule("secret-shift", { clientId: "c3", workerId: "w1", service: "활동지원", date: "2026-12-30", startTime: "10:00", endTime: "12:00" });
    routeFake.docs.set("schedules/secret-shift", { ...routeFake.docs.get("schedules/secret-shift"), note: "비밀 메모" });
  });

  it("인력 축 겹침은 코드와 겹친 시각뿐 — 대상자 id·이름·메모·문서 id가 없다", async () => {
    const result = await send(check, { items: [item({ clientId: "c1", workerId: "w1", service: "활동지원", date: "2026-12-30", startTime: "09:00", endTime: "11:00" })] }, "Bearer staff-1");

    expect(result).toEqual({
      status: 200,
      body: { ok: false, index: 0, failure: { code: "schedule-overlap", axis: "worker", message: "지원인력이 10:00~12:00에 이미 배정되어 있습니다." } },
    });
    expect(JSON.stringify(result.body)).not.toMatch(/c3|대상자-c3|비밀|secret-shift|활동지원/);
  });

  it("일일 한도 경고는 시간 수만 — 그날 담당 밖 근무의 시간이 합산돼도 어느 대상자인지는 없다", async () => {
    const result = await send(check, { items: [item({ clientId: "c1", workerId: "w1", service: "활동지원", date: "2026-12-30", startTime: "13:00", endTime: "23:30" })] }, "Bearer staff-1");

    expect(result.body).toEqual({ ok: true, items: [{ hasWarning: true, dailyLimitExcess: { limitHours: 12, usedHours: 2, addedHours: 10.5 } }] });
    expect(JSON.stringify(result.body)).not.toMatch(/c3|비밀|secret-shift/);
  });

  it("담당하지 않는 대상자로 보내면 코드만 — 그 대상자의 근무와 겹치는지 알려 주지 않는다", async () => {
    const result = await send(check, { items: [item({ clientId: "c3", workerId: "w2", service: "활동지원", date: "2026-12-30", startTime: "10:00", endTime: "12:00" })] }, "Bearer staff-1");

    expect(result.body).toEqual({ ok: false, index: 0, failure: { code: "unassigned-client" } });
  });

  it("지운 대상자의 근무를 담당 대상자로 옮기면 코드만 — 저장과 같은 client-not-found(사용자 결정 2026-11-25)", async () => {
    seedSchedule("gone-shift", { clientId: "c5", workerId: "w1", service: "활동지원", date: "2026-12-31", startTime: "09:00", endTime: "11:00" });
    const moved = item({ id: "gone-shift", clientId: "c1", workerId: "w1", service: "활동지원", date: "2026-12-31", startTime: "09:00", endTime: "11:00" });

    expect((await send(check, { items: [moved] }, "Bearer staff-1")).body).toEqual({ ok: false, index: 0, failure: { code: "client-not-found" } });
    expect(await send(save, { items: [moved] }, "Bearer staff-1")).toEqual({ status: 400, body: { error: "client-not-found" } });
  });

  it("겸직 주거코치 근무와 겹쳐도 시각만(화면 판정은 이 근무를 모른다)", async () => {
    const result = await send(check, { items: [item({ clientId: "c1", workerId: "w6", service: "활동지원", date: "2026-12-31", startTime: "11:00", endTime: "13:00" })] }, "Bearer staff-1");

    expect(result.body).toEqual({ ok: false, index: 0, failure: { code: "schedule-overlap", axis: "worker", message: "지원인력이 08:00~12:00에 이미 배정되어 있습니다." } });
  });
});

describe("입구는 저장과 같다", () => {
  const ok = item({ clientId: "c1", workerId: "w1", service: "활동지원", date: "2026-12-30", startTime: "09:00", endTime: "11:00" });

  it.each([
    ["must-change-password", 403],
    ["editor-required", 403],
    ["active-user-required", 403],
    ["maintenance-mode", 503],
    ["invalid-token", 401],
  ])("인증이 %s로 거부되면 저장과 같은 상태(%i) — 읽기 0", async (code, status) => {
    const dry = await send(check, { items: [ok] }, `Bearer error:${code}`);
    const real = await send(save, { items: [ok] }, `Bearer error:${code}`);

    expect(dry).toEqual({ status, body: { error: code } });
    expect(real).toEqual(dry);
    expect(routeFake.reads).toEqual([]);
    expect(limits.scoped).toEqual([]);
  });

  it.each([
    ["항목 없음", { items: [] }],
    ["항목이 배열이 아님", { items: "x" }],
    ["쓰기 계약 위반(시각 형식)", { items: [{ ...ok, startTime: "9시" }] }],
    ["같은 근무 두 번", { items: [{ ...ok, id: "e1" }, { ...ok, id: "e1", startTime: "13:00", endTime: "14:00" }] }],
    ["기간이 너무 김", { items: [ok, { ...ok, date: "2027-02-28" }] }],
  ])("본문 검사(%s)는 저장과 같은 코드·상태 — 레이트리밋을 쓰기 전에", async (_label, body) => {
    const dry = await send(check, body);
    const real = await send(save, body);

    expect(dry.status).toBe(400);
    expect(dry).toEqual(real);
    expect(limits.scoped).toEqual([]);
  });

  it("근무 창이 보내는 만큼만 — 11건이면 400 `invalid-schedule-batch-size`(저장은 150건까지 받는다)", async () => {
    const items = Array.from({ length: 11 }, (_, index) => ({ ...ok, startTime: `0${index % 10}:00`.slice(-5), endTime: "23:00" }));
    expect(await send(check, { items })).toEqual({ status: 400, body: { error: "invalid-schedule-batch-size" } });
    expect(limits.scoped).toEqual([]);
  });

  it("수정할 근무가 없으면 저장과 같은 400 `schedule-not-found`", async () => {
    const body = { items: [{ ...ok, id: "missing" }] };
    expect(await send(check, body)).toEqual({ status: 400, body: { error: "schedule-not-found" } });
    expect(await send(save, body)).toEqual({ status: 400, body: { error: "schedule-not-found" } });
  });

  it("사전 판정 한도를 넘으면 429 `rate-limit-exceeded` — 읽지 않는다", async () => {
    limits.reject = true;
    expect(await send(check, { items: [ok] })).toEqual({ status: 429, body: { error: "rate-limit-exceeded" } });
    expect(routeFake.reads).toEqual([]);
  });
});
