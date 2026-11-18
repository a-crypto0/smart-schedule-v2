// src/server/schedules/bulkSaveReads.test.ts
// 일괄 저장 1회(지난달 복사·패턴 적용·CSV — 150건씩 독립 요청)의 **읽기·쓰기·삭제 계측**(3-4 3-a · B4-001).
//
// 실제 라우트(POST /api/schedules)를 가짜 DB(`scheduleRouteFakeDb.ts` — 과금 읽기를 Firestore 규칙대로 센다)에 대고, 운영 모양의 센터
// (`bulkSaveFixture.ts`)에 한 달치를 청크로 잇따라 보낸다 — 앞 청크가 저장한 근무를 다음 청크가 읽는다. 청크마다
//  - 서버 읽기 = 트랜잭션 안 과금 읽기 + 트랜잭션 밖 3(편집자 users · 점검 플래그 · 레이트리밋 버킷),
//  - 쓰기 = 커밋된 set·update(근무·감사·형제·게이트·신호) + 레이트리밋 1, 삭제 = 날짜 락,
//  - 저장자 달력 재요청(모델) = 그 청크에 든 대상자마다 by-clients 미스(게이트·캐시 4 + 그 대상자 월 ±1일 근무) + 30명 요청마다 users 1,
//    신호 = 그 청크에 든 대상자마다 1(신호 문서를 듣는 달력 하나당).
// 재요청은 청크마다 다시 받는 경우(달력 요청이 청크 사이에 끝나면 — 보통 그렇다)와 끝에 한 번 받는 경우를 함께 낸다.
// 날짜순(예전 — 계획이 보내던 순서)과 대상자 묶음순(`orderForChunkedSave` — `saveSchedulesBatch`가 보내는 순서)을 같은 센터로 잰다.
// 결과가 같다는 증명은 `bulkSaveOrder.route.test.ts`(실제 라우트)·`domain/schedule/bulkSaveOrder.test.ts`(무작위 판정 대조).
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/server/firebase/admin", async () => (await import("@/server/schedules/scheduleRouteFakeDb")).fakeAdminModule());
vi.mock("@/server/security/rateLimit", () => ({ consumeMutationRateLimit: async () => {} }));

import { POST } from "@/server/routes/schedules";
import { routeFake } from "@/server/schedules/scheduleRouteFakeDb";
import { monthShifts, seedBulkWorld, seedShifts, type BulkShift, type BulkWorldKind } from "@/server/schedules/bulkSaveFixture";
import { CLIENT_MONTH_CACHE_HIT_READS, estimateBulkSaveCost } from "@/domain/schedule/bulkOperationCost";
import { BY_CLIENTS_MAX_PER_REQUEST } from "@/domain/shared/batchLimits";
import { MAX_SCHEDULE_BATCH_SIZE } from "@/domain/schedule/scheduleMutation";
import { orderForChunkedSave } from "@/domain/schedule/bulkSaveOrder";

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

interface BulkSaveMeasure {
  items: number;
  chunks: number;
  serverReads: number;
  writes: number;
  deletes: number;
  failure?: string;
  maxClientsPerChunk: number;
  refetchAfterEachChunk: number;
  refetchOnce: number;
  signalReads: number;
}

/**
 * 센터(150명)를 심고 대상자 0..batch−1의 2월(지난달 원본)을, `othersFilled`면 나머지 대상자의 2·3월도 깐 뒤 그 대상자들의 3월을
 * `order`가 정한 순서로 150건씩 보낸다. 실패한 청크에서 멈춘다(화면과 같다).
 */
async function measureBulkSave(
  kind: BulkWorldKind,
  batch: number,
  othersFilled: boolean,
  order: (planned: BulkShift[]) => BulkShift[] = (planned) => planned,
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
  const items = order(planned);
  const measure: BulkSaveMeasure = {
    items: planned.length, chunks: 0, serverReads: 0, writes: 0, deletes: 0,
    maxClientsPerChunk: 0, refetchAfterEachChunk: 0, refetchOnce: 0, signalReads: 0,
  };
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
    measure.refetchAfterEachChunk += refetchReads(clients);
  }
  measure.refetchOnce = refetchReads([...new Set(planned.map((shift) => shift.clientId))]);
  return measure;
}

describe("일괄 저장 1회 계측 — 날짜순(예전: 계획이 보내는 순서 그대로)", () => {
  it("30명 × 1달(전담 인력, 다른 대상자 3월은 이미 채움) — 청크마다 30명 × 4~5일을 처음부터 다시 읽는다", async () => {
    expect(await measureBulkSave("sparse", 30, true)).toMatchInlineSnapshot(`
      {
        "chunks": 7,
        "deletes": 53,
        "items": 1019,
        "maxClientsPerChunk": 30,
        "refetchAfterEachChunk": 5037,
        "refetchOnce": 1143,
        "serverReads": 1906,
        "signalReads": 210,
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
          "items": 1929,
          "maxClientsPerChunk": 30,
          "refetchAfterEachChunk": 15241,
          "refetchOnce": 2053,
          "serverReads": 5812,
          "signalReads": 390,
          "writes": 5628,
        },
        "shared": {
          "chunks": 12,
          "deletes": 57,
          "items": 1747,
          "maxClientsPerChunk": 30,
          "refetchAfterEachChunk": 13135,
          "refetchOnce": 1871,
          "serverReads": 4947,
          "signalReads": 360,
          "writes": 5121,
        },
        "tangled": {
          "chunks": 12,
          "deletes": 57,
          "items": 1767,
          "maxClientsPerChunk": 30,
          "refetchAfterEachChunk": 13155,
          "refetchOnce": 1891,
          "serverReads": 4829,
          "signalReads": 360,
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
});

describe("일괄 저장 1회 계측 — 대상자 묶음순(saveSchedulesBatch가 보내는 순서)", () => {
  it("30명 × 1달 지난달 복사(전담 인력) — 서버 읽기 ≤ 1,200 · 재요청 포함 ≤ 2,600, 청크마다 대상자 ≤ 8명", async () => {
    const before = await measureBulkSave("sparse", 30, true);
    const after = await measureBulkSave("sparse", 30, true, orderForChunkedSave);
    expect(after).toMatchInlineSnapshot(`
      {
        "chunks": 7,
        "deletes": 204,
        "items": 1019,
        "maxClientsPerChunk": 6,
        "refetchAfterEachChunk": 1336,
        "refetchOnce": 1143,
        "serverReads": 1130,
        "signalReads": 36,
        "writes": 2175,
      }
    `);
    expect(after.failure).toBeUndefined();
    expect(after.serverReads).toBeLessThanOrEqual(1_200);
    expect(after.serverReads + after.refetchAfterEachChunk).toBeLessThanOrEqual(2_600);
    expect(after.maxClientsPerChunk).toBeLessThanOrEqual(8);
    // 날짜순보다 서버 읽기 40%↓ · 재요청 70%↓ · 쓰기(게이트·신호) 줄고, 날짜 락 삭제는 청크가 한 달을 잡아 는다.
    expect(after.serverReads).toBeLessThan(before.serverReads * 0.6);
    expect(after.refetchAfterEachChunk).toBeLessThan(before.refetchAfterEachChunk * 0.3);
    expect(after.writes).toBeLessThan(before.writes);
    expect(after.deletes).toBeGreaterThan(before.deletes);
  }, 30_000);

  it("같은 날 공유(shared)·한 방향 사슬(chained)은 줄고, 서로 얽힌 센터(tangled)는 날짜순 그대로 — 어느 쪽도 늘지 않는다", async () => {
    const measures = {
      shared: await measureBulkSave("shared", 30, true, orderForChunkedSave),
      chained: await measureBulkSave("chained", 30, true, orderForChunkedSave),
      tangled: await measureBulkSave("tangled", 30, true, orderForChunkedSave),
    };
    expect(measures).toMatchInlineSnapshot(`
      {
        "chained": {
          "chunks": 13,
          "deletes": 368,
          "items": 1929,
          "maxClientsPerChunk": 6,
          "refetchAfterEachChunk": 2909,
          "refetchOnce": 2053,
          "serverReads": 3165,
          "signalReads": 51,
          "writes": 4144,
        },
        "shared": {
          "chunks": 12,
          "deletes": 339,
          "items": 1747,
          "maxClientsPerChunk": 6,
          "refetchAfterEachChunk": 2437,
          "refetchOnce": 1871,
          "serverReads": 2039,
          "signalReads": 49,
          "writes": 3751,
        },
        "tangled": {
          "chunks": 12,
          "deletes": 57,
          "items": 1767,
          "maxClientsPerChunk": 30,
          "refetchAfterEachChunk": 13155,
          "refetchOnce": 1891,
          "serverReads": 4829,
          "signalReads": 360,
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
    expect(measures.tangled).toEqual(await measureBulkSave("tangled", 30, true));
  }, 60_000);

  it("예상 건수(`estimateBulkSaveCost` — 화면 안내·measure:read-budget)와 대조: 쓰기 ±5% · 삭제 ±15% · 읽기는 공유 인력 몫을 빼 20~30% 적다", async () => {
    for (const [kind, batch] of [["sparse", 30], ["shared", 30], ["sparse", 150]] as const) {
      const measure = await measureBulkSave(kind, batch, false, orderForChunkedSave);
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

  it("150명 × 1달을 한 번에 — 청크마다 대상자가 몇 명뿐이라 쓰기 상한에 걸리지 않고 끝까지 저장된다", async () => {
    const measure = await measureBulkSave("sparse", 150, false, orderForChunkedSave);
    expect(measure).toMatchInlineSnapshot(`
      {
        "chunks": 35,
        "deletes": 1007,
        "items": 5114,
        "maxClientsPerChunk": 7,
        "refetchAfterEachChunk": 6437,
        "refetchOnce": 5733,
        "serverReads": 4753,
        "signalReads": 183,
        "writes": 10921,
      }
    `);
    expect(measure.failure).toBeUndefined();
    expect(measure.serverReads).toBeLessThanOrEqual(5_000);
  }, 30_000);
});
