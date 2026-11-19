// src/server/schedules/bulkSaveReads.test.ts
// 일괄 저장 1회(지난달 복사·패턴 적용·CSV — 150건씩 독립 요청)의 **읽기·쓰기·삭제 계측**(3-4 3-a · B4-001).
//
// 실제 라우트(POST /api/schedules)를 가짜 DB(`scheduleRouteFakeDb.ts` — 과금 읽기를 Firestore 규칙대로 센다)에 대고, 운영 모양의 센터
// (`bulkSaveFixture.ts`)에 한 달치를 청크로 잇따라 보낸다 — 앞 청크가 저장한 근무를 다음 청크가 읽는다. 청크마다
//  - 서버 읽기 = 트랜잭션 안 과금 읽기 + 트랜잭션 밖 3(편집자 users · 점검 플래그 · 레이트리밋 버킷). 3-4 3-b ②부터 (대상자, 달)이 8 이하인
//    청크(대상자 묶음)는 대상자-월 캐시 문서를 대상자마다 1건 더 읽는다(write-through — 이 세계엔 캐시가 없어 게이트는 읽지 않는다. 30명 복사 1,060 → 1,096),
//  - 쓰기 = 커밋된 set·update(근무·감사·형제·게이트·신호) + 레이트리밋 1, 삭제 = 날짜 락,
//  - 저장자 달력 재요청(모델) = 그 청크에 든 대상자마다 by-clients 미스(게이트·캐시 4 + 그 대상자 월 ±1일 근무) + 30명 요청마다 users 1,
//    신호 = 그 청크에 든 대상자마다 1(신호 문서를 듣는 달력 하나당).
// 재요청은 청크마다 다시 받는 경우(달력 요청이 청크 사이에 끝나면 — 보통 그렇다)와 끝에 한 번 받는 경우를 함께 낸다.
// 날짜순(예전 — 계획이 보내던 순서), 대상자 묶음순 후보(`groupedChunkOrder`), `saveSchedulesBatch`가 실제로 보내는 순서(`planChunkedSave` — 둘의
// 청크별 읽기를 셈해 늘지 않을 때만 묶음순, 화면이 검증 조회로 든 기존 근무를 넘긴다)를 같은 센터로 잰다. 청크 셈(`simulateChunkedSave`)은
// 기존 근무를 다 넘기면 이 계측과 같아야 한다.
// 결과가 같다는 증명은 `bulkSaveOrder.route.test.ts`(실제 라우트)·`domain/schedule/bulkSaveOrder.test.ts`(무작위 판정 대조).
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/server/firebase/admin", async () => (await import("@/server/schedules/scheduleRouteFakeDb")).fakeAdminModule());
vi.mock("@/server/security/rateLimit", () => ({ consumeMutationRateLimit: async () => {} }));

import { POST } from "@/server/routes/schedules";
import { getAdminDb } from "@/server/firebase/admin";
import { getOrComputeClientMonthSchedules } from "@/server/cache/reportCache";
import { routeFake } from "@/server/schedules/scheduleRouteFakeDb";
import { monthShifts, seedBulkWorld, seedShifts, type BulkShift, type BulkWorldKind } from "@/server/schedules/bulkSaveFixture";
import { CLIENT_MONTH_CACHE_HIT_READS, estimateBulkSaveCost } from "@/domain/schedule/bulkOperationCost";
import { BY_CLIENTS_MAX_PER_REQUEST } from "@/domain/shared/batchLimits";
import { MAX_SCHEDULE_BATCH_SIZE } from "@/domain/schedule/scheduleMutation";
import { groupedChunkOrder, planChunkedSave } from "@/domain/schedule/bulkSaveOrder";
import { simulateChunkedSave, totalChunkReads, type ChunkCostItem } from "@/domain/schedule/chunkedSaveCost";

/** 트랜잭션 밖 읽기 — `requireScheduleEditor`의 users 1 · 점검 플래그 1 · `consumeMutationRateLimit` 1(가짜 DB는 세지 않는다). */
const OUTSIDE_TRANSACTION_READS = 3;
const CENTER = 150;

async function post(items: BulkShift[]) {
  const response = await POST(new NextRequest("https://example.test/api/schedules", {
    method: "POST",
    headers: { Authorization: "Bearer admin-1", "Content-Type": "application/json" },
    body: JSON.stringify({ items }),
  }));
  return { status: response.status, body: await response.json() as { error?: string } };
}

/** by-clients 미스 1명 — 게이트·캐시 4 + 그 대상자의 3월 ±1일 근무(0건이어도 1). */
function clientMonthMissReads(clientId: string): number {
  let docs = 0;
  for (const [path, data] of routeFake.docs) {
    if (path.startsWith("schedules/") && data.clientId === clientId && String(data.date) >= "2027-02-28" && String(data.date) <= "2027-04-01") docs += 1;
  }
  return CLIENT_MONTH_CACHE_HIT_READS + Math.max(1, docs);
}

function refetchReads(clientIds: readonly string[]): number {
  return Math.ceil(clientIds.length / BY_CLIENTS_MAX_PER_REQUEST) + clientIds.reduce((sum, id) => sum + clientMonthMissReads(id), 0);
}

/**
 * 달력이 그 달을 열어 둔 상태(대상자-월 캐시가 맞다)의 재요청 — 실제 캐시 빌더로 센다(30명 요청마다 users 1 — `refetchReads`와 같은 몫).
 * 캐시 다시 쓰기(미스) 수도 함께.
 */
async function builderRefetch(clientIds: readonly string[]): Promise<{ reads: number; writes: number }> {
  routeFake.billedReads = 0;
  const writesBefore = routeFake.outsideWrites.length;
  for (const id of clientIds) await getOrComputeClientMonthSchedules(getAdminDb() as never, id, 2027, 3, false);
  return {
    reads: Math.ceil(clientIds.length / BY_CLIENTS_MAX_PER_REQUEST) + routeFake.billedReads,
    writes: routeFake.outsideWrites.length - writesBefore,
  };
}

interface BulkSaveMeasure {
  items: number;
  chunks: number;
  /** 대상자 묶음순으로 보냈는지(`plan`일 때 — `planChunkedSave`가 고른 것). */
  grouped: boolean;
  serverReads: number;
  /** 보내기 전 DB의 근무를 다 넘긴 청크 셈 — 다 저장되면 `serverReads`와 같아야 한다. */
  simulatedReads: number;
  writes: number;
  deletes: number;
  failure?: string;
  maxClientsPerChunk: number;
  refetchAfterEachChunk: number;
  refetchOnce: number;
  signalReads: number;
  /** `warm`일 때만 — 재요청(실제 빌더)이 캐시를 다시 쓴 수(미스). */
  refetchCacheWrites?: number;
}

/** 보내기 전 DB의 근무 전부(청크 셈 대조용). */
function storedSchedules(): ChunkCostItem[] {
  return [...routeFake.docs]
    .filter(([path]) => path.startsWith("schedules/"))
    .map(([path, data]) => ({ id: path, ...data }) as unknown as ChunkCostItem);
}

/**
 * 화면(지난달 복사 패널 — 관리자)이 들고 있는 기존 근무: 지난달 원본(고른 대상자의 2월) + 대상 월 ±1일 검증 조회(고른 대상자 축 ∪ 원본 인력 축).
 * `saveSchedulesBatch`에 넘겨 순서를 고르는 데 쓰는 것과 같은 모양이다 — 창 끝(±2일째)과 축 밖 근무는 없다.
 */
function panelPool(batchClients: ReadonlySet<string>): ChunkCostItem[] {
  const all = storedSchedules();
  const source = all.filter((item) => batchClients.has(item.clientId) && item.date.startsWith("2027-02"));
  const workers = new Set(source.map((item) => item.workerId));
  const validation = all.filter((item) => item.date >= "2027-02-28" && item.date <= "2027-04-01"
    && (batchClients.has(item.clientId) || workers.has(item.workerId)));
  return [...source, ...validation];
}

type BulkOrder = "date" | "grouped" | "plan";

/**
 * 센터(150명)를 심고 대상자 0..batch−1의 2월(지난달 원본)을, `othersFilled`면 나머지 대상자의 2·3월도 깐 뒤 그 대상자들의 3월을
 * `order` 순서로 150건씩 보낸다 — date = 계획 그대로, grouped = 대상자 묶음순 후보, plan = `planChunkedSave`가 고른 순서(화면이 든 기존
 * 근무 `panelPool`로). 실패한 청크에서 멈춘다(화면과 같다).
 */
async function measureBulkSave(
  kind: BulkWorldKind,
  batch: number,
  othersFilled: boolean,
  order: BulkOrder = "date",
  /** 달력이 그 달·그 대상자들을 열어 둔 채(대상자-월 캐시가 맞다) — 재요청을 모델 대신 실제 빌더로 센다. */
  warm = false,
): Promise<BulkSaveMeasure> {
  seedBulkWorld(kind, CENTER);
  const batchClients = Array.from({ length: batch }, (_, index) => index);
  seedShifts(monthShifts(kind, batchClients, CENTER, 2027, 2), "feb-");
  if (othersFilled) {
    const others = Array.from({ length: CENTER - batch }, (_, index) => index + batch);
    seedShifts(monthShifts(kind, others, CENTER, 2027, 2), "feb-o-");
    seedShifts(monthShifts(kind, others, CENTER, 2027, 3), "mar-o-");
  }
  const planned = monthShifts(kind, batchClients, CENTER, 2027, 3);
  const plan = order === "plan" ? planChunkedSave(planned, panelPool(new Set(planned.map((shift) => shift.clientId)))) : undefined;
  const items = plan ? plan.items : order === "grouped" ? groupedChunkOrder(planned) : planned;
  const measure: BulkSaveMeasure = {
    items: planned.length, chunks: 0, grouped: plan?.grouped ?? order === "grouped", serverReads: 0,
    simulatedReads: totalChunkReads(simulateChunkedSave(items, storedSchedules())), writes: 0, deletes: 0,
    maxClientsPerChunk: 0, refetchAfterEachChunk: 0, refetchOnce: 0, signalReads: 0,
    ...(warm && { refetchCacheWrites: 0 }),
  };
  const batchClientIds = [...new Set(planned.map((shift) => shift.clientId))];
  if (warm) await builderRefetch(batchClientIds);
  for (let start = 0; start < items.length; start += MAX_SCHEDULE_BATCH_SIZE) {
    const chunk = items.slice(start, start + MAX_SCHEDULE_BATCH_SIZE);
    routeFake.billedReads = 0;
    routeFake.committed.length = 0;
    const { status, body } = await post(chunk);
    const clients = [...new Set(chunk.map((shift) => shift.clientId))];
    measure.chunks += 1;
    measure.serverReads += routeFake.billedReads + OUTSIDE_TRANSACTION_READS;
    measure.writes += routeFake.committed.filter((write) => write.kind !== "delete").length + 1;
    measure.deletes += routeFake.committed.filter((write) => write.kind === "delete").length;
    measure.maxClientsPerChunk = Math.max(measure.maxClientsPerChunk, clients.length);
    if (status !== 200) {
      measure.failure = `${status} ${body.error} (청크 ${measure.chunks})`;
      break;
    }
    measure.signalReads += clients.length;
    if (warm) {
      const again = await builderRefetch(clients);
      measure.refetchAfterEachChunk += again.reads;
      measure.refetchCacheWrites! += again.writes;
    } else {
      measure.refetchAfterEachChunk += refetchReads(clients);
    }
  }
  measure.refetchOnce = warm ? (await builderRefetch(batchClientIds)).reads : refetchReads(batchClientIds);
  return measure;
}

describe("일괄 저장 1회 계측 — 날짜순(예전: 계획이 보내는 순서 그대로)", () => {
  it("30명 × 1달(전담 인력, 다른 대상자 3월은 이미 채움) — 청크마다 30명 × 4~5일을 처음부터 다시 읽는다", async () => {
    expect(await measureBulkSave("sparse", 30, true)).toMatchInlineSnapshot(`
      {
        "chunks": 7,
        "deletes": 53,
        "grouped": false,
        "items": 1019,
        "maxClientsPerChunk": 30,
        "refetchAfterEachChunk": 5037,
        "refetchOnce": 1143,
        "serverReads": 1906,
        "signalReads": 210,
        "simulatedReads": 1906,
        "writes": 2708,
      }
    `);
  }, 30_000);

  it("30명 × 1달 — 같은 날 두 대상자를 잇는 인력(shared)·한 방향 사슬(chained)·서로 얽힘(tangled)", async () => {
    expect({
      shared: await measureBulkSave("shared", 30, true),
      chained: await measureBulkSave("chained", 30, true),
      tangled: await measureBulkSave("tangled", 30, true),
    }).toMatchInlineSnapshot(`
      {
        "chained": {
          "chunks": 13,
          "deletes": 58,
          "grouped": false,
          "items": 1929,
          "maxClientsPerChunk": 30,
          "refetchAfterEachChunk": 15241,
          "refetchOnce": 2053,
          "serverReads": 5812,
          "signalReads": 390,
          "simulatedReads": 5812,
          "writes": 5628,
        },
        "shared": {
          "chunks": 12,
          "deletes": 57,
          "grouped": false,
          "items": 1747,
          "maxClientsPerChunk": 30,
          "refetchAfterEachChunk": 13135,
          "refetchOnce": 1871,
          "serverReads": 4947,
          "signalReads": 360,
          "simulatedReads": 4947,
          "writes": 5121,
        },
        "tangled": {
          "chunks": 12,
          "deletes": 57,
          "grouped": false,
          "items": 1767,
          "maxClientsPerChunk": 30,
          "refetchAfterEachChunk": 13155,
          "refetchOnce": 1891,
          "serverReads": 4829,
          "signalReads": 360,
          "simulatedReads": 4829,
          "writes": 5029,
        },
      }
    `);
  }, 30_000);

  it("150명 × 1달을 한 번에 — 첫 청크가 대상자 150명이라 트랜잭션 쓰기 상한(480)에 걸려 아무것도 저장되지 않는다", async () => {
    const measure = await measureBulkSave("sparse", 150, false);
    expect(measure.failure).toBe("409 schedule-batch-writes-exceeded (청크 1)");
    expect(measure.maxClientsPerChunk).toBe(150);
  }, 30_000);

  it("날짜순 예상(`estimateBulkSaveCost` order: date — 서로 얽힌 센터의 모델·안내)과 대조: 쓰기 ±5% · 읽기 60~100%, 150명 한 번은 쓰기 상한 청크로 센다", async () => {
    for (const [kind, batch] of [["sparse", 30], ["shared", 30]] as const) {
      const measure = await measureBulkSave(kind, batch, false);
      const planned = monthShifts(kind, Array.from({ length: batch }, (_, index) => index), CENTER, 2027, 3);
      const estimate = estimateBulkSaveCost({
        items: planned.length, clients: batch, workers: new Set(planned.map((shift) => shift.workerId)).size, daysInMonth: 31, order: "date",
      });
      const label = `${kind} ${batch}명`;
      expect(estimate.chunks, label).toBe(measure.chunks);
      expect(estimate.writes / measure.writes, label).toBeGreaterThan(0.95);
      expect(estimate.writes / measure.writes, label).toBeLessThan(1.05);
      expect(estimate.reads / measure.serverReads, label).toBeGreaterThan(0.6);
      expect(estimate.reads / measure.serverReads, label).toBeLessThan(1);
      expect(estimate.overWriteCapChunks, label).toBe(0);
    }
    const planned = monthShifts("sparse", Array.from({ length: CENTER }, (_, index) => index), CENTER, 2027, 3);
    const whole = estimateBulkSaveCost({
      items: planned.length, clients: CENTER, workers: new Set(planned.map((shift) => shift.workerId)).size, daysInMonth: 31, order: "date",
    });
    // 꽉 찬 청크는 다 넘는다 — 마지막 청크(14건)만 상한 안. 실제 라우트는 첫 청크에서 409(위).
    expect(whole.overWriteCapChunks).toBe(whole.chunks - 1);
  }, 30_000);
});

describe("일괄 저장 1회 계측 — saveSchedulesBatch가 보내는 순서(planChunkedSave)", () => {
  it("30명 × 1달 지난달 복사(전담 인력) — 묶음순, 서버 읽기 ≤ 1,200 · 재요청 포함 ≤ 2,600, 청크마다 대상자 ≤ 8명", async () => {
    const before = await measureBulkSave("sparse", 30, true);
    const after = await measureBulkSave("sparse", 30, true, "plan");
    expect(after).toMatchInlineSnapshot(`
      {
        "chunks": 7,
        "deletes": 204,
        "grouped": true,
        "items": 1019,
        "maxClientsPerChunk": 6,
        "refetchAfterEachChunk": 1312,
        "refetchOnce": 1143,
        "serverReads": 1096,
        "signalReads": 36,
        "simulatedReads": 1096,
        "writes": 2175,
      }
    `);
    expect(after.failure).toBeUndefined();
    expect(after.grouped).toBe(true);
    expect(after.serverReads).toBeLessThanOrEqual(1_200);
    expect(after.serverReads + after.refetchAfterEachChunk).toBeLessThanOrEqual(2_600);
    expect(after.maxClientsPerChunk).toBeLessThanOrEqual(8);
    // 날짜순보다 서버 읽기 40%↓ · 재요청 70%↓ · 쓰기(게이트·신호) 줄고, 날짜 락 삭제는 청크가 한 달을 잡아 는다.
    expect(after.serverReads).toBeLessThan(before.serverReads * 0.6);
    expect(after.refetchAfterEachChunk).toBeLessThan(before.refetchAfterEachChunk * 0.3);
    expect(after.writes).toBeLessThan(before.writes);
    expect(after.deletes).toBeGreaterThan(before.deletes);
  }, 30_000);

  it("달력이 그 달을 열어 둔 채(대상자-월 캐시가 맞다) — 대상자 묶음 청크가 캐시를 고쳐 써(write-through) 청크마다 재요청이 히트", async () => {
    const cold = await measureBulkSave("sparse", 30, true, "plan");
    const warm = await measureBulkSave("sparse", 30, true, "plan", true);
    expect(warm).toMatchInlineSnapshot(`
      {
        "chunks": 7,
        "deletes": 204,
        "grouped": true,
        "items": 1019,
        "maxClientsPerChunk": 6,
        "refetchAfterEachChunk": 151,
        "refetchCacheWrites": 0,
        "refetchOnce": 121,
        "serverReads": 1204,
        "signalReads": 36,
        "simulatedReads": 1096,
        "writes": 2211,
      }
    `);
    // 트랜잭션은 대상자마다 게이트 3을 더 읽고 고친 캐시 1을 더 쓰지만, 재요청이 미스(그 대상자 한 달)에서 히트(게이트 3 + 캐시 1)가 된다.
    expect(warm.serverReads).toBe(cold.serverReads + 3 * cold.signalReads);
    expect(warm.writes).toBe(cold.writes + cold.signalReads);
    expect(warm.refetchCacheWrites).toBe(0);
    expect(warm.refetchAfterEachChunk).toBeLessThan(cold.refetchAfterEachChunk * 0.2);
  }, 30_000);

  it("같은 날 공유(shared)·한 방향 사슬(chained)은 줄고, 서로 얽힌 센터(tangled)는 날짜순 그대로", async () => {
    const measures = {
      shared: await measureBulkSave("shared", 30, true, "plan"),
      chained: await measureBulkSave("chained", 30, true, "plan"),
      tangled: await measureBulkSave("tangled", 30, true, "plan"),
    };
    expect(measures).toMatchInlineSnapshot(`
      {
        "chained": {
          "chunks": 13,
          "deletes": 368,
          "grouped": true,
          "items": 1929,
          "maxClientsPerChunk": 6,
          "refetchAfterEachChunk": 2724,
          "refetchOnce": 2053,
          "serverReads": 2808,
          "signalReads": 50,
          "simulatedReads": 2808,
          "writes": 4136,
        },
        "shared": {
          "chunks": 12,
          "deletes": 339,
          "grouped": true,
          "items": 1747,
          "maxClientsPerChunk": 6,
          "refetchAfterEachChunk": 2437,
          "refetchOnce": 1871,
          "serverReads": 2088,
          "signalReads": 49,
          "simulatedReads": 2088,
          "writes": 3751,
        },
        "tangled": {
          "chunks": 12,
          "deletes": 57,
          "grouped": false,
          "items": 1767,
          "maxClientsPerChunk": 30,
          "refetchAfterEachChunk": 13155,
          "refetchOnce": 1891,
          "serverReads": 4829,
          "signalReads": 360,
          "simulatedReads": 4829,
          "writes": 5029,
        },
      }
    `);
    for (const kind of ["shared", "chained", "tangled"] as const) {
      const before = await measureBulkSave(kind, 30, true);
      expect(measures[kind].serverReads, kind).toBeLessThanOrEqual(before.serverReads);
      expect(measures[kind].refetchAfterEachChunk, kind).toBeLessThanOrEqual(before.refetchAfterEachChunk);
      expect(measures[kind].writes, kind).toBeLessThanOrEqual(before.writes);
    }
    expect(measures.tangled).toEqual({ ...await measureBulkSave("tangled", 30, true), grouped: false });
  }, 60_000);

  it("여러 대상자를 다른 날 맡는 인력(spread·rotate) — 묶음순 후보가 날짜순보다 많이 읽으면 날짜순 그대로, 고른 순서는 어느 모양에서도 날짜순보다 많지 않다", async () => {
    const table: Record<string, string> = {};
    for (const kind of ["spread1", "spread2", "spread3", "spread6", "rotate"] as const) {
      const date = await measureBulkSave(kind, 30, true);
      const grouped = await measureBulkSave(kind, 30, true, "grouped");
      const plan = await measureBulkSave(kind, 30, true, "plan");
      table[kind] = `날짜순 ${date.serverReads} · 묶음순 ${grouped.serverReads} → ${plan.grouped ? "묶음순" : "날짜순"} ${plan.serverReads}`;
      expect(plan.serverReads, kind).toBeLessThanOrEqual(date.serverReads);
      expect(plan.serverReads, kind).toBe(Math.min(date.serverReads, grouped.serverReads));
    }
    // rotate(날마다 다른 인력)는 묶음순 청크마다 인력 ≈30명의 한 달을 읽어 날짜순의 3배쯤이다 — 그래서 날짜순. spread는 인력이 겹치는 대상자를
    // 한 청크에 모아(`groupedChunkOrder`의 고르는 차례) 묶음순이 싸다 — 받은 순서대로 모으면 spread3·spread6이 날짜순보다 많았다(리뷰 계측 1,029 → 1,559 · 2,445).
    expect(table).toMatchInlineSnapshot(`
      {
        "rotate": "날짜순 1552 · 묶음순 4809 → 날짜순 1552",
        "spread1": "날짜순 1333 · 묶음순 529 → 묶음순 529",
        "spread2": "날짜순 1898 · 묶음순 829 → 묶음순 829",
        "spread3": "날짜순 2412 · 묶음순 1231 → 묶음순 1231",
        "spread6": "날짜순 3850 · 묶음순 2474 → 묶음순 2474",
      }
    `);
  }, 60_000);

  it("청크 셈(`simulateChunkedSave`)은 기존 근무를 다 넘기면 실제 라우트 읽기와 같다 — 모든 모양 · 날짜순·묶음순", async () => {
    for (const kind of ["sparse", "shared", "chained", "tangled", "spread3", "rotate"] as const) {
      for (const order of ["date", "grouped"] as const) {
        const measure = await measureBulkSave(kind, 30, true, order);
        expect(measure.failure, `${kind} ${order}`).toBeUndefined();
        expect(measure.simulatedReads, `${kind} ${order}`).toBe(measure.serverReads);
      }
    }
  }, 60_000);

  it("예상 건수(`estimateBulkSaveCost` — 화면 안내·measure:read-budget)와 대조: 쓰기 ±5% · 삭제 ±15% · 읽기는 공유 인력 몫을 빼 20~30% 적다", async () => {
    for (const [kind, batch] of [["sparse", 30], ["shared", 30], ["sparse", 150]] as const) {
      const measure = await measureBulkSave(kind, batch, false, "plan");
      expect(measure.grouped).toBe(true);
      const planned = monthShifts(kind, Array.from({ length: batch }, (_, index) => index), CENTER, 2027, 3);
      const estimate = estimateBulkSaveCost({
        items: planned.length, clients: batch, workers: new Set(planned.map((shift) => shift.workerId)).size, daysInMonth: 31,
      });
      const label = `${kind} ${batch}명`;
      expect(estimate.chunks, label).toBe(measure.chunks);
      expect(estimate.writes / measure.writes, label).toBeGreaterThan(0.95);
      expect(estimate.writes / measure.writes, label).toBeLessThan(1.05);
      expect(estimate.deletes / measure.deletes, label).toBeGreaterThan(0.85);
      expect(estimate.deletes / measure.deletes, label).toBeLessThan(1.15);
      expect(estimate.reads / measure.serverReads, label).toBeGreaterThan(0.7);
      expect(estimate.reads / measure.serverReads, label).toBeLessThan(1);
    }
  }, 60_000);

  it("150명 × 1달을 한 번에 — 날짜순은 첫 청크가 쓰기 상한에 걸리므로 묶음순, 청크마다 대상자가 몇 명뿐이라 끝까지 저장된다", async () => {
    const measure = await measureBulkSave("sparse", 150, false, "plan");
    expect(measure).toMatchInlineSnapshot(`
      {
        "chunks": 35,
        "deletes": 1007,
        "grouped": true,
        "items": 5114,
        "maxClientsPerChunk": 7,
        "refetchAfterEachChunk": 6413,
        "refetchOnce": 5733,
        "serverReads": 4889,
        "signalReads": 183,
        "simulatedReads": 4889,
        "writes": 10921,
      }
    `);
    expect(measure.failure).toBeUndefined();
    expect(measure.serverReads).toBeLessThanOrEqual(5_000);
  }, 30_000);

  it("서로 얽힌 센터(tangled) 150명을 한 번에 — 묶음을 나눌 수 없어 날짜순 그대로 쓰기 상한에 걸린다, 청크 셈이 그 청크를 미리 짚는다", async () => {
    seedBulkWorld("tangled", CENTER);
    const planned = monthShifts("tangled", Array.from({ length: CENTER }, (_, index) => index), CENTER, 2027, 3);
    const plan = planChunkedSave(planned);
    expect(plan.grouped).toBe(false);
    expect(plan.overWriteCapChunks.slice(0, 3)).toEqual([1, 2, 3]);
    const measure = await measureBulkSave("tangled", CENTER, false, "plan");
    expect(measure.failure).toBe("409 schedule-batch-writes-exceeded (청크 1)");
  }, 30_000);
});
