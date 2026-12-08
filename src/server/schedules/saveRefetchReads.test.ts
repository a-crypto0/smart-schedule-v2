// src/server/schedules/saveRefetchReads.test.ts
// 근무 단건 저장 1회의 **끝에서 끝까지 읽기·쓰기 계측** — 저장 트랜잭션 + 저장자 달력의 재요청(3-4 3-b ② · B4 P03 · 계획 5.5).
//
// 운영 모양의 센터(`bulkSaveFixture.ts` sparse — 150명, 3월은 다 차 있다)에서 관리자가 대상자 1명의 3월 달력을 보는 채로 근무 1건을
// 새로 넣고(06:00~08:00 활동지원) → 하루 옮기고(달 안은 하루 앞으로, 3/31은 4/1로 — 달이 바뀐다) → 지운다. 요청마다
//  - 트랜잭션 = 실제 라우트(POST·DELETE /api/schedules)의 트랜잭션 과금 읽기 + 밖 3(편집자 users · 점검 플래그 · 레이트리밋 버킷),
//  - 재요청 = 신호를 받은 저장자 달력이 그 대상자-월을 다시 받는 것 — by-clients 1건의 인가 2(편집자 users · 활성 대상자 요약/대상자 문서)
//    + 실제 캐시 빌더(`getOrComputeClientMonthSchedules` — 게이트 3 + 캐시 1, 미스면 그 대상자 3월 ±1일 근무)를 같은 세계에서 센다.
// 재요청이 돌려준 근무는 원본에서 바로 고른 것(Firestore 순서)과 같아야 한다 — 읽기를 줄여도 화면이 낡지 않는지.
// 표본: 대상자 0~14 × 3/3(수)·3/6(토)·3/7(일)·3/31(수), 저장자는 그 대상자의 주 담당.
//
// 옛 코드(저장이 대상자-월 캐시를 무효화만 — b144908에서 잼): 평균 새로 넣기 17.5 + 41 = 58.5 · 옮기기 22.7 + 41 = 63.7 · 지우기 12 + 40 = 52,
// 재요청마다 캐시 다시 쓰기 1. 지금(write-through — `clientMonthWriteThrough.ts`): 트랜잭션이 캐시 문서 1 + 게이트 3을 더 읽고 고친 캐시 1건을
// 더 쓰는 대신 재요청은 히트(인가 2 + 게이트 3 + 캐시 1 = 6)다. 지우기의 재요청 미스(최대 65)는 3/31 → 4/1로 옮긴 근무를 지울 때다 — 후보가 그
// 근무의 달(4월)이라 3월 캐시(4/1을 앞뒤 하루로 담는다)는 무효화된다(표본 60 중 15).
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/server/firebase/admin", async () => (await import("@/server/schedules/scheduleRouteFakeDb")).fakeAdminModule());
vi.mock("@/server/security/rateLimit", () => ({ consumeMutationRateLimit: async () => {} }));

import { DELETE, POST } from "@/server/routes/schedules";
import { getAdminDb } from "@/server/firebase/admin";
import { getOrComputeClientMonthSchedules } from "@/server/cache/reportCache";
import { routeFake } from "@/server/schedules/scheduleRouteFakeDb";
import { bulkClientId, monthShifts, seedBulkWorld, seedShifts } from "@/server/schedules/bulkSaveFixture";
import { shiftDate } from "@/domain/shared/dateHelpers";
import type { Firestore } from "@/server/firebase/firestore";
import type { Schedule } from "@/types";

/** 트랜잭션 밖 읽기 — `requireScheduleEditor`의 users 1 · 점검 플래그 1 · `consumeMutationRateLimit` 1(가짜 DB는 세지 않는다). */
const OUTSIDE_TRANSACTION_READS = 3;
/** by-clients 요청 1건의 인가 — `requireActiveUser`의 users 1 + 관리자 `knownClientIds` 요약 1(사회복지사는 대상자 문서 1). */
const BY_CLIENTS_REQUEST_READS = 2;
const CENTER = 150;
const SAMPLE_CLIENTS = 15;
const SAMPLE_DATES = ["2027-03-03", "2027-03-06", "2027-03-07", "2027-03-31"];

const db = () => getAdminDb() as unknown as Firestore;

async function send(method: "POST" | "DELETE", body: unknown) {
  const handler = method === "POST" ? POST : DELETE;
  const response = await handler(new NextRequest("https://example.test/api/schedules", {
    method,
    headers: { Authorization: "Bearer admin-1", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
  return { status: response.status, body: await response.json() as { error?: string } };
}

/** 요청 1건 — 트랜잭션 과금 읽기 + 밖 3, 커밋된 쓰기(set·update)와 삭제. */
async function measuredRequest(method: "POST" | "DELETE", body: unknown) {
  routeFake.billedReads = 0;
  routeFake.committed.length = 0;
  const result = await send(method, body);
  expect(result, JSON.stringify(body)).toMatchObject({ status: 200 });
  return {
    reads: routeFake.billedReads + OUTSIDE_TRANSACTION_READS,
    writes: routeFake.committed.filter((write) => write.kind !== "delete").length,
    deletes: routeFake.committed.filter((write) => write.kind === "delete").length,
    savedId: routeFake.committed.find((write) => write.kind === "set" && write.path.startsWith("schedules/"))?.path.slice("schedules/".length),
  };
}

/** 원본에서 바로 고른 대상자의 3월 ±1일 — Firestore 순서(날짜 → 문서 id). */
function recomputed(clientId: string): Schedule[] {
  return [...routeFake.docs]
    .filter(([path, data]) => path.startsWith("schedules/") && data.clientId === clientId
      && String(data.date) >= "2027-02-28" && String(data.date) <= "2027-04-01")
    .map(([path, data]) => ({ id: path.slice("schedules/".length), ...data }) as Schedule)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** 저장자 달력의 재요청 — by-clients 인가 2 + 캐시 빌더 읽기, 캐시 다시 쓰기 수. 돌려준 근무가 원본과 같은지 본다. */
async function refetch(clientId: string) {
  routeFake.billedReads = 0;
  const writesBefore = routeFake.outsideWrites.length;
  const schedules = await getOrComputeClientMonthSchedules(db(), clientId, 2027, 3, false);
  expect(schedules).toEqual(recomputed(clientId));
  return { reads: routeFake.billedReads + BY_CLIENTS_REQUEST_READS, writes: routeFake.outsideWrites.length - writesBefore };
}

function summarize(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return { mean: Math.round(mean * 10) / 10, p95: sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)], max: sorted.at(-1)! };
}

type Step = "create" | "move" | "delete";

async function measure() {
  seedBulkWorld("sparse", CENTER);
  seedShifts(monthShifts("sparse", Array.from({ length: CENTER }, (_, index) => index), CENTER, 2027, 3), "mar-");
  const rows: Record<Step, { transaction: number[]; refetch: number[]; endToEnd: number[]; writes: number[]; refetchWrites: number[] }> = {
    create: { transaction: [], refetch: [], endToEnd: [], writes: [], refetchWrites: [] },
    move: { transaction: [], refetch: [], endToEnd: [], writes: [], refetchWrites: [] },
    delete: { transaction: [], refetch: [], endToEnd: [], writes: [], refetchWrites: [] },
  };
  const record = async (step: Step, clientId: string, request: { reads: number; writes: number }) => {
    const again = await refetch(clientId);
    rows[step].transaction.push(request.reads);
    rows[step].refetch.push(again.reads);
    rows[step].endToEnd.push(request.reads + again.reads);
    rows[step].writes.push(request.writes);
    rows[step].refetchWrites.push(again.writes);
  };
  for (let index = 0; index < SAMPLE_CLIENTS; index += 1) {
    const clientId = bulkClientId(index);
    const workerId = `p${String(index).padStart(3, "0")}`;
    for (const date of SAMPLE_DATES) {
      // 저장자 달력이 이 대상자의 3월을 열어 둔 상태 — 서버 캐시가 맞다.
      await refetch(clientId);
      const shift = { clientId, workerId, service: "활동지원", date, startTime: "06:00", endTime: "08:00", note: "" };
      const created = await measuredRequest("POST", { items: [shift] });
      await record("create", clientId, created);
      const movedDate = date.endsWith("-31") ? shiftDate(date, 1) : shiftDate(date, -1);
      await record("move", clientId, await measuredRequest("POST", { items: [{ ...shift, id: created.savedId, date: movedDate }] }));
      await record("delete", clientId, await measuredRequest("DELETE", { ids: [created.savedId] }));
    }
  }
  const summary = (step: Step) => ({
    transaction: summarize(rows[step].transaction),
    refetch: summarize(rows[step].refetch),
    endToEnd: summarize(rows[step].endToEnd),
    transactionWrites: summarize(rows[step].writes),
    refetchCacheWrites: summarize(rows[step].refetchWrites),
  });
  return { samples: rows.create.transaction.length, create: summary("create"), move: summary("move"), delete: summary("delete") };
}

describe("근무 단건 저장 1회 — 트랜잭션 + 저장자 달력 재요청", () => {
  it("전담 인력 센터(sparse) — 새로 넣기 · 하루 옮기기(3/31 → 4/1은 달이 바뀐다) · 지우기", async () => {
    expect(await measure()).toMatchInlineSnapshot(`
      {
        "create": {
          "endToEnd": {
            "max": 37,
            "mean": 27.5,
            "p95": 32,
          },
          "refetch": {
            "max": 6,
            "mean": 6,
            "p95": 6,
          },
          "refetchCacheWrites": {
            "max": 0,
            "mean": 0,
            "p95": 0,
          },
          "transaction": {
            "max": 31,
            "mean": 21.5,
            "p95": 26,
          },
          "transactionWrites": {
            "max": 9,
            "mean": 7,
            "p95": 7,
          },
        },
        "delete": {
          "endToEnd": {
            "max": 77,
            "mean": 29.7,
            "p95": 54,
          },
          "refetch": {
            "max": 65,
            "mean": 14.5,
            "p95": 42,
          },
          "refetchCacheWrites": {
            "max": 1,
            "mean": 0.3,
            "p95": 1,
          },
          "transaction": {
            "max": 18,
            "mean": 15.2,
            "p95": 18,
          },
          "transactionWrites": {
            "max": 6,
            "mean": 5.8,
            "p95": 6,
          },
        },
        "move": {
          "endToEnd": {
            "max": 41,
            "mean": 33,
            "p95": 38,
          },
          "refetch": {
            "max": 6,
            "mean": 6,
            "p95": 6,
          },
          "refetchCacheWrites": {
            "max": 0,
            "mean": 0,
            "p95": 0,
          },
          "transaction": {
            "max": 35,
            "mean": 27,
            "p95": 32,
          },
          "transactionWrites": {
            "max": 10,
            "mean": 7.8,
            "p95": 10,
          },
        },
        "samples": 60,
      }
    `);
  }, 120_000);
});
