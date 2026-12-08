// src/server/routes/house-coach-shifts.checks.test.ts
// 주거코치 근무 저장·삭제의 **판정 분기**(A3-008) — 코치 판정·하루 유형 충돌·시간 겹침(±1일 조회)·겸직(주거코치 + 지원인력)의 근무와의
// 교차 겹침·주 52시간(월~일 경계·주를 넘는 배치·수정·함께 지우기 반영)·없는 문서·입구 검사·기록(작성자·감사·보고서 게이트). 휴게 0분·락 경합은
// `house-coach-shifts.test.ts`, 삭제 + 저장의 원자성은 `house-coach-shifts.atomic.test.ts`, 실제 트랜잭션의 락 경합은 통합 테스트가 본다.
//
// 가짜 DB는 트랜잭션 함수가 끝까지 돌았을 때만 쓰기를 "커밋"해 문서에 반영한다(Firestore와 같은 원자성) — 거부된 요청은 아무것도 남기지 않는다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

type Ref = { id: string; path: string };
type Where = [field: string, op: string, value: unknown];
type Query = { collection: string; wheres: Where[] };
type Write = { kind: "set" | "delete"; path: string; data?: Record<string, unknown> };

const mocks = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  committed: [] as Array<{ kind: "set" | "delete"; path: string; data?: Record<string, unknown> }>,
  transactions: 0,
  rateLimitCalls: 0,
  rateLimitError: null as Error | null,
}));

function matches(data: Record<string, unknown>, [field, op, value]: Where): boolean {
  const actual = data[field];
  if (op === "in") return (value as unknown[]).includes(actual);
  if (op === ">=") return String(actual) >= String(value);
  if (op === "<=") return String(actual) <= String(value);
  if (op === "==") return actual === value;
  throw new Error(`가짜 쿼리가 모르는 연산자: ${op}`);
}

vi.mock("@/server/firebase/admin", () => {
  let autoId = 0;
  const makeQuery = (collection: string, wheres: Where[]): Query & { where: (...w: Where) => unknown } => ({
    collection,
    wheres,
    where: (...w: Where) => makeQuery(collection, [...wheres, w]),
  });
  return {
    requireAdmin: async () => ({ uid: "admin-1", name: "관리자" }),
    getAdminDb: () => ({
      collection: (name: string) => ({
        doc: (id?: string) => {
          const docId = id ?? `auto-${++autoId}`;
          return { id: docId, path: `${name}/${docId}` };
        },
        where: (...w: Where) => makeQuery(name, [w]),
      }),
      runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        mocks.transactions += 1;
        const staged: Write[] = [];
        const transaction = {
          getAll: async (...refs: Ref[]) => refs.map((ref) => {
            const data = mocks.docs.get(ref.path);
            return { id: ref.id, exists: data !== undefined, data: () => data };
          }),
          get: async (query: Query) => ({
            docs: [...mocks.docs.entries()]
              .filter(([path]) => path.startsWith(`${query.collection}/`))
              .filter(([, data]) => query.wheres.every((w) => matches(data, w)))
              .map(([path, data]) => ({ id: path.split("/")[1], data: () => data })),
          }),
          set: (ref: Ref, data: Record<string, unknown>) => { staged.push({ kind: "set", path: ref.path, data }); },
          delete: (ref: Ref) => { staged.push({ kind: "delete", path: ref.path }); },
        };
        const result = await fn(transaction);
        // 함수가 던지면 여기까지 오지 않는다 — 스테이징한 쓰기는 버려진다.
        for (const write of staged) {
          if (write.kind === "set") mocks.docs.set(write.path, write.data!);
          else mocks.docs.delete(write.path);
        }
        mocks.committed.push(...staged);
        return result;
      },
    }),
  };
});
vi.mock("@/server/security/rateLimit", () => ({
  consumeMutationRateLimit: async () => {
    mocks.rateLimitCalls += 1;
    if (mocks.rateLimitError) throw mocks.rateLimitError;
  },
}));

import { DELETE, POST } from "./house-coach-shifts";

function send(method: "POST" | "DELETE", body: unknown): Promise<Response> {
  const handler = method === "POST" ? POST : DELETE;
  return handler(new NextRequest("https://example.test/api/house-coach-shifts", {
    method,
    headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
}

async function result(response: Promise<Response>) {
  const res = await response;
  return { status: res.status, body: await res.json() as { success?: boolean; error?: string } };
}

const save = (items: unknown[], extra: Record<string, unknown> = {}) => result(send("POST", { items, ...extra }));
const remove = (ids: unknown) => result(send("DELETE", { ids }));

const STAMP = { createdBy: "admin-0", updatedBy: "admin-0", createdAt: "2026-06-01T00:00:00.000Z", updatedAt: "2026-06-01T00:00:00.000Z" };

/** 저장 요청 항목 — 기본은 coach-1의 2026-07-02(목) 09~13시, 휴게 0분. */
const item = (over: Record<string, unknown> = {}) => ({
  coachId: "coach-1", date: "2026-07-02", startTime: "09:00", endTime: "13:00", isOvernightEnd: false,
  breakMinutes: 0, nightBreakMinutes: 0, note: "", ...over,
});
const marker = (dayType: string, over: Record<string, unknown> = {}) => ({
  coachId: "coach-1", date: "2026-07-02", dayType, startTime: "00:00", endTime: "00:00", isOvernightEnd: false, note: "",
  ...(dayType === "education" && { educationMinutes: 120 }),
  ...over,
});

function seedShift(id: string, over: Record<string, unknown> = {}) {
  mocks.docs.set(`houseCoachShifts/${id}`, { ...item(), coachName: "김코치", ...STAMP, ...over });
}
// D12: 08:00~21:00, 휴게 60분 → 실근로 12시간.
const d12 = (date: string, coachId = "coach-1") => ({ coachId, date, startTime: "08:00", endTime: "21:00", isOvernightEnd: false, breakMinutes: 60 });

function seedUser(uid: string, roles: string[], over: Record<string, unknown> = {}) {
  mocks.docs.set(`users/${uid}`, { name: uid, role: roles[0], roles, isActive: true, ...over });
}

const shiftDocs = () => [...mocks.docs.entries()]
  .filter(([path]) => path.startsWith("houseCoachShifts/"))
  .map(([path, data]) => ({ id: path.split("/")[1], ...data }) as Record<string, unknown> & { id: string });
const committedUnder = (prefix: string) => mocks.committed.filter((write) => write.path.startsWith(prefix));

/** 거부된 요청은 문서를 하나도 바꾸지 않는다(트랜잭션 원자성). */
async function expectRejected(run: () => Promise<{ status: number; body: unknown }>, status: number, error: string) {
  const before = new Map(mocks.docs);
  expect(await run()).toEqual({ status, body: { error } });
  expect(mocks.committed).toEqual([]);
  expect(mocks.docs).toEqual(before);
}

beforeEach(() => {
  mocks.docs.clear();
  mocks.committed.length = 0;
  mocks.transactions = 0;
  mocks.rateLimitCalls = 0;
  mocks.rateLimitError = null;
  seedUser("coach-1", ["coach"]);
  seedUser("coach-2", ["coach"]);
});

describe("코치 판정 — 활성 주거코치 역할이 있어야 배정한다(겸직은 합집합)", () => {
  it.each([
    ["사용자 문서가 없다", () => mocks.docs.delete("users/coach-1")],
    ["지원인력 역할뿐이다", () => seedUser("coach-1", ["worker"])],
    ["사용 중지된 주거코치다", () => seedUser("coach-1", ["coach"], { isActive: false })],
    ["사회복지사 역할뿐이다", () => seedUser("coach-1", ["staff"])],
  ])("%s → 400 invalid-coach, 아무것도 쓰지 않는다", async (_label, arrange) => {
    arrange();
    await expectRejected(() => save([item()]), 400, "invalid-coach");
  });

  it("주거코치 + 지원인력 겸직은 배정한다 — 역할 순서와 무관", async () => {
    seedUser("coach-1", ["worker", "coach"]);
    expect(await save([item()])).toEqual({ status: 200, body: { success: true } });
    expect(shiftDocs()).toHaveLength(1);
  });

  it("같은 요청의 뒤 항목이 막히면 앞 항목도 저장하지 않는다", async () => {
    seedUser("w1", ["worker"]);
    await expectRejected(() => save([item(), item({ coachId: "w1" })]), 400, "invalid-coach");
  });
});

describe("하루 유형 충돌 — 주휴·연차 날에는 근무를 시작할 수 없고 마커는 하루 1건 (409 house-coach-day-conflict)", () => {
  it.each([
    ["연차 날에 근무를 시작한다", () => seedShift("leave", marker("annualLeave")), () => [item()]],
    ["주휴 날에 근무를 시작한다", () => seedShift("rest", marker("weeklyRest")), () => [item()]],
    ["근무가 있는 날을 연차로 지정한다", () => seedShift("work"), () => [marker("annualLeave")]],
    ["마커가 있는 날에 마커를 하나 더", () => seedShift("edu", marker("education")), () => [marker("weeklyRest")]],
    ["같은 요청 안에서 연차와 근무", () => undefined, () => [marker("annualLeave"), item()]],
  ])("%s", async (_label, arrange, items) => {
    arrange();
    await expectRejected(() => save(items()), 409, "house-coach-day-conflict");
  });

  it("교육·회의는 같은 날 근무와 함께 둔다(근무 전 교육)", async () => {
    seedShift("edu", marker("education"));
    expect((await save([item()])).status).toBe(200);
    expect(shiftDocs().map((shift) => shift.dayType ?? "work").sort()).toEqual(["education", "work"]);
  });

  it("다른 코치의 연차·같은 코치의 다른 날 연차는 충돌이 아니다", async () => {
    seedShift("other", marker("annualLeave", { coachId: "coach-2" }));
    seedShift("yesterday", marker("annualLeave", { date: "2026-07-01" }));
    expect((await save([item()])).status).toBe(200);
  });

  it("연차 마커를 고쳐 저장하는 것은 자기 자신과 충돌하지 않는다", async () => {
    seedShift("leave", marker("annualLeave"));
    expect((await save([marker("annualLeave", { id: "leave", note: "사유 수정" })])).status).toBe(200);
    expect(shiftDocs()).toEqual([expect.objectContaining({ id: "leave", dayType: "annualLeave", note: "사유 수정" })]);
  });
});

describe("시간 겹침 — 같은 코치 안에서, 전날·다음 날 자정 넘김까지 (409 house-coach-shift-overlap)", () => {
  it.each([
    ["같은 시간", () => seedShift("a", { startTime: "10:00", endTime: "12:00" }), item()],
    // 조회 범위가 ±1일이어야 보인다 — 저장 날짜만 읽으면 전날 시작한 야간 근무를 놓친다.
    ["전날 22시~익일 6시 근무와 새벽 5시 시작", () => seedShift("night", { date: "2026-07-01", startTime: "22:00", endTime: "06:00", isOvernightEnd: true }),
      item({ startTime: "05:00", endTime: "09:00" })],
    ["새 야간 근무가 다음 날 새벽 근무와 겹친다", () => seedShift("dawn", { date: "2026-07-03", startTime: "05:00", endTime: "09:00" }),
      item({ startTime: "22:00", endTime: "06:00", isOvernightEnd: true })],
  ])("%s", async (_label, arrange, saved) => {
    arrange();
    await expectRejected(() => save([saved]), 409, "house-coach-shift-overlap");
  });

  it("같은 요청 안의 두 근무가 겹친다", async () => {
    await expectRejected(() => save([item(), item({ startTime: "12:00", endTime: "15:00" })]), 409, "house-coach-shift-overlap");
  });

  it("맞닿은 시각(13시 끝·13시 시작)과 다른 코치의 같은 시간은 겹침이 아니다", async () => {
    seedShift("morning", { startTime: "09:00", endTime: "13:00" });
    seedShift("other", { coachId: "coach-2" });
    expect((await save([item({ startTime: "13:00", endTime: "17:00" })])).status).toBe(200);
  });

  it("근무를 고칠 때 고치기 전의 자기 자신과는 겹치지 않는다", async () => {
    seedShift("s1");
    expect((await save([item({ id: "s1", startTime: "10:00", endTime: "14:00" })])).status).toBe(200);
    expect(shiftDocs()).toEqual([expect.objectContaining({ id: "s1", startTime: "10:00", endTime: "14:00" })]);
  });
});

// 같은 사람(coachId == workerId)의 지원인력 근무(schedules)와 시간이 겹치면 이중배정이다. 그 사람의 근무만 workerId로 좁혀 읽는다.
describe("겸직 교차 검사 — 같은 사람의 지원인력 근무와 겹치면 거부", () => {
  const seedSchedule = (id: string, over: Record<string, unknown> = {}) => mocks.docs.set(`schedules/${id}`, {
    clientId: "c1", workerId: "coach-1", service: "활동지원", date: "2026-07-02", startTime: "10:00", endTime: "12:00", isOvernightEnd: false,
    ...over,
  });
  beforeEach(() => seedUser("coach-1", ["coach", "worker"]));

  it("같은 날 지원인력 근무와 겹친다", async () => {
    seedSchedule("sc1");
    await expectRejected(() => save([item()]), 409, "house-coach-shift-overlap");
  });

  it("전날 자정을 넘긴 지원인력 근무와 겹친다", async () => {
    seedSchedule("night", { date: "2026-07-01", startTime: "23:00", endTime: "10:00", isOvernightEnd: true });
    await expectRejected(() => save([item()]), 409, "house-coach-shift-overlap");
  });

  it("다른 사람의 근무·같은 사람의 겹치지 않는 근무는 막지 않는다", async () => {
    seedSchedule("other", { workerId: "w9" });
    seedSchedule("after", { startTime: "13:00", endTime: "15:00" });
    expect((await save([item()])).status).toBe(200);
  });
});

describe("주 52시간 — 저장 날짜가 속한 월~일 주의 실근로 합 (409 coach-weekly-hour-limit-exceeded)", () => {
  // 2026-07-06(월)~07-09(목) 12시간씩 = 48시간.
  const seedWeek = () => ["2026-07-06", "2026-07-07", "2026-07-08", "2026-07-09"]
    .forEach((date) => seedShift(`d-${date}`, d12(date)));

  it("48시간 + 금요일 5시간 = 53시간은 거부한다", async () => {
    seedWeek();
    await expectRejected(() => save([item({ date: "2026-07-10", startTime: "09:00", endTime: "14:00" })]), 409, "coach-weekly-hour-limit-exceeded");
  });

  it("정확히 52시간은 받는다", async () => {
    seedWeek();
    expect((await save([item({ date: "2026-07-10", startTime: "09:00", endTime: "13:00" })])).status).toBe(200);
  });

  it("다음 주 월요일은 새 주다 — 앞 일요일은 앞 주에 센다", async () => {
    // 앞 주는 48 + 일요일 12 = 60시간으로 이미 넘쳤고, 다음 주는 화~목 36시간이다. 월~일 주면 월요일 12시간을 더해 48시간이다
    // (일~토 주였다면 일요일 12 + 월 12 + 화~목 36 = 60시간이라 거부된다).
    seedWeek();
    seedShift("sun", d12("2026-07-12"));
    ["2026-07-14", "2026-07-15", "2026-07-16"].forEach((date) => seedShift(`d-${date}`, d12(date)));
    expect((await save([item({ ...d12("2026-07-13") })])).status).toBe(200);
  });

  it("일요일은 그 주의 끝이다 — 기존 일요일 4시간 + 48시간 + 금요일 1시간 = 53시간은 거부한다", async () => {
    // 주 조회 범위가 월요일 + 6(일요일)까지여야 일요일 근무가 보인다.
    seedWeek();
    seedShift("sun", { date: "2026-07-12", startTime: "09:00", endTime: "13:00" });
    await expectRejected(() => save([item({ date: "2026-07-10", startTime: "09:00", endTime: "10:00" })]), 409, "coach-weekly-hour-limit-exceeded");
  });

  // 한 요청의 항목이 두 주에 걸치면 조회 범위는 첫 항목 주의 월요일부터 마지막 항목 주의 일요일까지다 — 한쪽 주만 읽으면
  // 다른 주의 기존 시간을 못 보고 53시간을 통과시킨다.
  it("주를 넘는 배치 — 앞 주 일요일 4시간과 이번 주 금요일 5시간을 함께 저장해도 이번 주 48시간을 센다", async () => {
    seedWeek();
    await expectRejected(() => save([
      item({ date: "2026-07-05", startTime: "09:00", endTime: "13:00" }),
      item({ date: "2026-07-10", startTime: "09:00", endTime: "14:00" }),
    ]), 409, "coach-weekly-hour-limit-exceeded");
  });

  it("주를 넘는 배치 — 다음 주 월요일 4시간과 이번 주 금요일 5시간(요청 순서가 날짜순이 아니어도)", async () => {
    seedWeek();
    await expectRejected(() => save([
      item({ date: "2026-07-13", startTime: "09:00", endTime: "13:00" }),
      item({ date: "2026-07-10", startTime: "09:00", endTime: "14:00" }),
    ]), 409, "coach-weekly-hour-limit-exceeded");
  });

  it("주를 넘는 배치가 두 주 모두 한도 안이면 받는다", async () => {
    seedWeek();
    expect((await save([
      item({ date: "2026-07-13", startTime: "09:00", endTime: "13:00" }),
      item({ date: "2026-07-10", startTime: "09:00", endTime: "13:00" }),
    ])).status).toBe(200);
    expect(shiftDocs()).toHaveLength(6);
  });

  it("다른 코치의 시간·연차 마커는 세지 않는다", async () => {
    seedWeek();
    seedShift("other", d12("2026-07-10", "coach-2"));
    seedShift("leave", marker("annualLeave", { date: "2026-07-11" }));
    expect((await save([item({ date: "2026-07-10", startTime: "09:00", endTime: "13:00" })])).status).toBe(200);
  });

  it("고치는 근무는 고치기 전 시간이 빠진다 — 52시간 꽉 찬 주에서 금요일 4시간을 다른 4시간으로 옮긴다", async () => {
    seedWeek();
    seedShift("fri", { date: "2026-07-10", startTime: "09:00", endTime: "13:00" });
    expect((await save([item({ id: "fri", date: "2026-07-10", startTime: "13:00", endTime: "17:00" })])).status).toBe(200);
  });

  it("함께 지우는 근무는 빠진다 — 월요일을 지우면 금요일 5시간이 들어간다", async () => {
    seedWeek();
    const response = await save([item({ date: "2026-07-10", startTime: "09:00", endTime: "14:00" })], { deleteIds: ["d-2026-07-06"] });
    expect(response.status).toBe(200);
    expect(shiftDocs().map((shift) => shift.date).sort()).toEqual(["2026-07-07", "2026-07-08", "2026-07-09", "2026-07-10"]);
  });
});

describe("입구 검사 — 트랜잭션·레이트리밋 전에 끊는다", () => {
  it.each([
    ["items가 비었다", { items: [] }],
    ["items가 배열이 아니다", { items: { 0: item() } }],
    ["항목이 201건이다", { items: Array.from({ length: 201 }, () => item()) }],
    ["시각이 형식에 맞지 않는다", { items: [item({ startTime: "9시" })] }],
    ["코치 id가 문서 경로를 깨뜨린다", { items: [item({ coachId: "a/b" })] }],
    ["모르는 하루 유형", { items: [marker("holiday")] }],
  ])("%s → 400", async (_label, body) => {
    const response = await result(send("POST", body));
    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/^invalid-house-coach-shift-/);
    expect(mocks.transactions).toBe(0);
    expect(mocks.rateLimitCalls).toBe(0);
  });

  it.each([
    ["빈 목록", []],
    ["배열이 아님", "s1"],
    ["경로가 깨지는 id", ["a/b"]],
    ["201건", Array.from({ length: 201 }, (_, index) => `s${index}`)],
  ])("삭제 ids가 %s → 400", async (_label, ids) => {
    expect(await remove(ids)).toEqual({ status: 400, body: { error: "invalid-house-coach-shift-batch" } });
    expect(mocks.transactions).toBe(0);
    expect(mocks.rateLimitCalls).toBe(0);
  });

  it("레이트리밋을 넘기면 429이고 트랜잭션을 열지 않는다", async () => {
    mocks.rateLimitError = new Error("schedule-rate-limit-exceeded");
    expect(await save([item()])).toEqual({ status: 429, body: { error: "schedule-rate-limit-exceeded" } });
    expect(await remove(["s1"])).toEqual({ status: 429, body: { error: "schedule-rate-limit-exceeded" } });
    expect(mocks.transactions).toBe(0);
  });
});

describe("없는 근무 — 계획이 낡았으면 전체를 거부한다 (404 house-coach-shift-not-found)", () => {
  it("없는 근무를 고친다", async () => {
    await expectRejected(() => save([item({ id: "gone" })]), 404, "house-coach-shift-not-found");
  });

  it("지울 근무 중 하나라도 없으면 있는 근무도 지우지 않는다", async () => {
    seedShift("s1");
    await expectRejected(() => remove(["s1", "gone"]), 404, "house-coach-shift-not-found");
  });
});

describe("기록 — 작성자·감사 로그·보고서 게이트", () => {
  it("수정은 처음 작성 기록을 유지하고 수정자만 바꾼다", async () => {
    seedShift("s1");
    expect((await save([item({ id: "s1", note: "메모" })])).status).toBe(200);
    expect(mocks.docs.get("houseCoachShifts/s1")).toMatchObject({
      coachName: "coach-1", note: "메모", createdBy: "admin-0", createdAt: STAMP.createdAt, updatedBy: "admin-1",
    });
    expect(mocks.docs.get("houseCoachShifts/s1")!.updatedAt).not.toBe(STAMP.updatedAt);
  });

  it("만들기·고치기·지우기마다 감사 로그 1건(행위자 관리자)", async () => {
    seedShift("s1");
    seedShift("s2", { date: "2026-07-03" });
    expect((await save([item({ date: "2026-07-04" }), item({ id: "s1", note: "수정" })], { deleteIds: ["s2"] })).status).toBe(200);
    const audits = committedUnder("auditLogs/").map((write) => write.data!);
    expect(audits.map((audit) => audit.action).sort()).toEqual(["houseCoachShift.create", "houseCoachShift.delete", "houseCoachShift.update"]);
    expect(audits.every((audit) => audit.actorUid === "admin-1" && audit.actorRole === "admin")).toBe(true);
  });

  it("달을 옮기는 수정은 옮기기 전·후 두 달의 보고서 게이트를 올린다", async () => {
    seedShift("s1", { date: "2026-06-30" });
    expect((await save([item({ id: "s1", date: "2026-07-01" })])).status).toBe(200);
    expect(committedUnder("reportSources/").map((write) => write.path).sort())
      .toEqual(["reportSources/houseCoachShifts-2026-06", "reportSources/houseCoachShifts-2026-07"]);
  });

  it("삭제는 지운 근무의 달 게이트를 올리고 지운 근무를 감사 로그에 남긴다", async () => {
    seedShift("s1", { date: "2026-08-31" });
    expect(await remove(["s1"])).toEqual({ status: 200, body: { success: true } });
    expect(shiftDocs()).toEqual([]);
    expect(committedUnder("reportSources/").map((write) => write.path)).toEqual(["reportSources/houseCoachShifts-2026-08"]);
    expect(committedUnder("auditLogs/").map((write) => write.data!.action)).toEqual(["houseCoachShift.delete"]);
  });
});
