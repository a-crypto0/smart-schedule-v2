// src/server/schedules/transactionReadRounds.test.ts
// 근무 저장·삭제·사전 판정 트랜잭션의 **왕복 수(지연)**와, 읽기가 실패할 때 트랜잭션 함수가 던지는 오류(3-4 3-c · B4 P14 · A3-036).
//
// 가짜 DB(`scheduleRouteFakeDb.ts`)는 같은 왕복에 보낸 읽기를 함께 끝내고(SDK처럼 첫 읽기가 트랜잭션을 열어 그 응답 전에 보낸 읽기는
// 뒤로 줄 선다), 트랜잭션마다 걸린 왕복(커밋 제외)을 센다. 왕복 × 읽기 1회 지연 ≈ 트랜잭션 지연이고, 날짜 락은 읽은 때부터 커밋까지
// 쥐므로 락 보유 시간도 "락 뒤의 왕복"만큼이다. 과금 읽기는 함께 내고 바뀌지 않아야 한다(같은 읽기 집합 — 지문은 `schedules.mutationTrace.test.ts`).
// 오류: SDK는 트랜잭션 함수가 던진 오류로 재시도(ABORTED 등)를 정한다 — 읽기를 함께 보내도 **직렬로 읽던 때 먼저 읽던 쪽의 오류**를
// 던져야 재시도 판단이 도착 순서에 달리지 않는다. 그래서 늦게 실패하는 앞 읽기와 바로 실패하는 뒤 읽기를 함께 주입한다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/server/firebase/admin", async () => (await import("@/server/schedules/scheduleRouteFakeDb")).fakeAdminModule());
vi.mock("@/server/security/rateLimit", () => ({
  consumeMutationRateLimit: async () => {},
  consumeScopedRateLimit: async () => {},
}));

import { DELETE, POST } from "@/server/routes/schedules";
import { POST as CHECK } from "@/server/routes/schedules/check";
import { getAdminDb } from "@/server/firebase/admin";
import { getOrComputeClientMonthSchedules } from "@/server/cache/reportCache";
import { readStageOf, routeFake, seedSchedule, seedWorld, type Read, type Shift } from "@/server/schedules/scheduleRouteFakeDb";
import { monthShifts, seedBulkWorld, seedShifts } from "@/server/schedules/bulkSaveFixture";
import { MAX_SCHEDULE_BATCH_SIZE } from "@/domain/schedule/scheduleMutation";

type Handler = (request: NextRequest) => Promise<Response>;

const isQuery = (collection: string, field: string) => (read: Read) =>
  "get" in read && read.get === collection && read.where.some(([name]) => name === field);
const isGetAll = (collection: string) => (read: Read) => "getAll" in read && read.getAll.every((path) => path.startsWith(`${collection}/`));

async function send(handler: Handler, body: unknown, editor: "admin" | "staff" = "admin") {
  const response = await handler(new NextRequest("https://example.test/api/schedules", {
    method: handler === DELETE ? "DELETE" : "POST",
    headers: { Authorization: editor === "staff" ? "Bearer staff-1" : "Bearer admin-1", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
  return { status: response.status, body: await response.json() as Record<string, unknown> };
}

/**
 * 요청 1건의 왕복·락을 쥔 왕복·과금 읽기·읽기 호출 수(트랜잭션 안). 락을 쥔 왕복 = 락 읽기가 나간 왕복부터 끝까지(커밋 왕복은 빼고 센다) —
 * 같은 날짜를 만지는 다른 저장이 그동안 기다리거나 재시도된다. 락을 읽지 않는 사전 판정은 0.
 */
async function measure(handler: Handler, body: unknown, editor: "admin" | "staff" = "admin") {
  routeFake.transactionRounds.length = 0;
  routeFake.billedReads = 0;
  routeFake.reads.length = 0;
  const { status } = await send(handler, body, editor);
  expect(routeFake.transactionRounds).toHaveLength(1);
  const rounds = routeFake.transactionRounds[0];
  const lock = routeFake.reads.find(isGetAll("scheduleMutationLocks"));
  return {
    status,
    rounds,
    lockHeldRounds: lock ? rounds - readStageOf(lock)!.round : 0,
    reads: routeFake.reads.length,
    billed: routeFake.billedReads,
  };
}

const base: Shift = { clientId: "c1", workerId: "w1", service: "활동지원", date: "2026-12-30", startTime: "09:00", endTime: "11:00" };
const item = (shift: Shift & { id?: string }) => ({ note: "", ...shift });

function withoutBonus(id: string) {
  const { bonusHours: _capped, ...rest } = routeFake.docs.get(`schedules/${id}`)!;
  routeFake.docs.set(`schedules/${id}`, rest);
}

beforeEach(() => seedWorld());

describe("대표 동작의 왕복 수 — 직렬로 읽던 때(읽기 호출 수 = 왕복)", () => {
  it("단건 저장·사전 판정·삭제", async () => {
    const table: Record<string, Awaited<ReturnType<typeof measure>>> = {};

    table["새 근무 1건"] = await measure(POST, { items: [item(base)] });

    seedWorld();
    seedSchedule("e1", base);
    table["근무 1건 옮기기(수정)"] = await measure(POST, { items: [item({ ...base, id: "e1", date: "2026-12-31", startTime: "13:00", endTime: "15:00" })] });

    seedWorld();
    table["돌봄코치 1건(연간 한도)"] = await measure(POST, { items: [item({ ...base, clientId: "c2", service: "돌봄코치" })] });

    seedWorld();
    seedSchedule("e1", { ...base, workerId: "w2" });
    table["2인 지원 짝 + 새 근무"] = await measure(POST, {
      items: [item({ ...base, id: "e1", workerId: "w2", pairSupport: true }), item({ ...base, pairSupport: true })],
    });

    seedWorld();
    await getOrComputeClientMonthSchedules(getAdminDb() as never, "c1", 2026, 12, false);
    table["새 근무 1건 — 대상자-월 캐시가 맞다(write-through)"] = await measure(POST, { items: [item(base)] });

    seedWorld();
    routeFake.docs.set("holidayIndex/2026", { year: "2026", dates: {} });
    table["새 근무 1건 — 공휴일 색인 조각(날짜별 폴백)"] = await measure(POST, { items: [item(base)] });

    seedWorld();
    table["사전 판정 1건(사회복지사)"] = await measure(CHECK, { items: [item(base)] }, "staff");

    seedWorld();
    seedSchedule("e1", { ...base, date: "2027-01-01", startTime: "09:00", endTime: "17:00" });
    seedSchedule("e2", { ...base, clientId: "c2", service: "자부담", date: "2027-01-01", startTime: "18:00", endTime: "21:00" });
    withoutBonus("e2");
    table["활동지원 삭제(형제 가산 재배분)"] = await measure(DELETE, { ids: ["e1"] });

    seedWorld();
    seedSchedule("e1", { ...base, service: "데이케어" });
    table["데이케어 삭제(형제 없음)"] = await measure(DELETE, { ids: ["e1"] });

    expect(table).toMatchInlineSnapshot(`
      {
        "2인 지원 짝 + 새 근무": {
          "billed": 11,
          "lockHeldRounds": 6,
          "reads": 9,
          "rounds": 9,
          "status": 200,
        },
        "근무 1건 옮기기(수정)": {
          "billed": 11,
          "lockHeldRounds": 6,
          "reads": 9,
          "rounds": 9,
          "status": 200,
        },
        "데이케어 삭제(형제 없음)": {
          "billed": 4,
          "lockHeldRounds": 2,
          "reads": 4,
          "rounds": 4,
          "status": 200,
        },
        "돌봄코치 1건(연간 한도)": {
          "billed": 11,
          "lockHeldRounds": 7,
          "reads": 9,
          "rounds": 9,
          "status": 200,
        },
        "사전 판정 1건(사회복지사)": {
          "billed": 7,
          "lockHeldRounds": 0,
          "reads": 6,
          "rounds": 6,
          "status": 200,
        },
        "새 근무 1건": {
          "billed": 9,
          "lockHeldRounds": 6,
          "reads": 8,
          "rounds": 8,
          "status": 200,
        },
        "새 근무 1건 — 공휴일 색인 조각(날짜별 폴백)": {
          "billed": 13,
          "lockHeldRounds": 7,
          "reads": 9,
          "rounds": 9,
          "status": 200,
        },
        "새 근무 1건 — 대상자-월 캐시가 맞다(write-through)": {
          "billed": 12,
          "lockHeldRounds": 7,
          "reads": 9,
          "rounds": 9,
          "status": 200,
        },
        "활동지원 삭제(형제 가산 재배분)": {
          "billed": 8,
          "lockHeldRounds": 4,
          "reads": 6,
          "rounds": 6,
          "status": 200,
        },
      }
    `);
  });

  it("일괄 저장 — 30명 한 달(지난달 복사 모양, 150건 청크 날짜순)의 청크마다", async () => {
    seedBulkWorld("sparse", 150);
    const clients = Array.from({ length: 30 }, (_, index) => index);
    seedShifts(monthShifts("sparse", clients, 150, 2027, 2), "feb-");
    const planned = monthShifts("sparse", clients, 150, 2027, 3);
    const chunks: Array<Awaited<ReturnType<typeof measure>>> = [];
    for (let start = 0; start < planned.length; start += MAX_SCHEDULE_BATCH_SIZE) {
      chunks.push(await measure(POST, { items: planned.slice(start, start + MAX_SCHEDULE_BATCH_SIZE) }));
    }

    expect(chunks.every((chunk) => chunk.status === 200)).toBe(true);
    expect({
      chunks: chunks.length,
      rounds: chunks.map((chunk) => chunk.rounds),
      lockHeldRounds: chunks.map((chunk) => chunk.lockHeldRounds),
      reads: chunks.map((chunk) => chunk.reads),
      billed: chunks.reduce((total, chunk) => total + chunk.billed, 0),
    }).toMatchInlineSnapshot(`
      {
        "billed": 1791,
        "chunks": 7,
        "lockHeldRounds": [
          16,
          13,
          16,
          16,
          13,
          16,
          16,
        ],
        "reads": [
          18,
          15,
          18,
          18,
          15,
          18,
          18,
        ],
        "rounds": [
          18,
          15,
          18,
          18,
          15,
          18,
          18,
        ],
      }
    `);
  });
});

// ── 읽기 실패 — 트랜잭션 함수가 던지는 오류 ──────────────────────────────────

/** 재시도하지 않는 오류(SDK가 그대로 던진다) — 코드가 아니므로 500 `Internal server error`. */
const DEADLINE = () => Object.assign(new Error("4 DEADLINE_EXCEEDED: read did not finish in time"), { code: 4 });
/** 경합 — SDK 재시도를 다 쓴 뒤 라우트가 409 `schedule-busy`로 바꾼다(`normalizeScheduleMutationError`). */
const ABORTED = () => Object.assign(new Error("10 ABORTED: Too much contention on these documents. Please try again."), { code: 10 });

describe("읽기가 실패하면 직렬로 읽던 때와 같은 오류 — 재시도 판단이 도착 순서에 달리지 않는다", () => {
  it("저장: 근무자 축 조회가 늦게 실패하고 뒤의 겸직 주거코치 조회가 바로 ABORTED여도 앞의 오류(500) — 쓰지 않는다", async () => {
    routeFake.failReads.push(
      { match: isQuery("schedules", "workerId"), error: DEADLINE() },
      { match: isQuery("houseCoachShifts", "coachId"), error: ABORTED(), early: true },
    );

    const result = await send(POST, { items: [item(base)] });

    expect(result).toEqual({ status: 500, body: { error: "Internal server error" } });
    expect(routeFake.committed).toEqual([]);
  });

  it("저장: 락 읽기가 ABORTED면 409 schedule-busy(사용자가 다시 시도) — 쓰지 않는다", async () => {
    routeFake.failReads.push({ match: isGetAll("scheduleMutationLocks"), error: ABORTED() });

    const result = await send(POST, { items: [item(base)] });

    expect(result).toEqual({ status: 409, body: { error: "schedule-busy" } });
    expect(routeFake.committed).toEqual([]);
  });

  it("삭제: 대상자 읽기가 늦게 실패하고 뒤의 형제 조회가 바로 ABORTED여도 앞의 오류(500) — 쓰지 않는다", async () => {
    seedSchedule("e1", base);
    routeFake.failReads.push(
      { match: isGetAll("clients"), error: DEADLINE() },
      { match: isQuery("schedules", "workerId"), error: ABORTED(), early: true },
    );

    const result = await send(DELETE, { ids: ["e1"] });

    expect(result).toEqual({ status: 500, body: { error: "Internal server error" } });
    expect(routeFake.committed).toEqual([]);
  });

  it("삭제: 형제 조회가 ABORTED면 409 schedule-busy — 쓰지 않는다", async () => {
    seedSchedule("e1", base);
    routeFake.failReads.push({ match: isQuery("schedules", "workerId"), error: ABORTED() });

    const result = await send(DELETE, { ids: ["e1"] });

    expect(result).toEqual({ status: 409, body: { error: "schedule-busy" } });
    expect(routeFake.committed).toEqual([]);
  });
});
