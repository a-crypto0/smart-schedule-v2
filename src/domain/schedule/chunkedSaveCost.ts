// src/domain/schedule/chunkedSaveCost.ts
// 일괄 저장을 **정해진 순서로** 150건씩 보낼 때 청크(= 요청 1건 = 트랜잭션 1건)마다 서버(POST /api/schedules)가 읽고 쓰는 양 — 순수 계산
// (3-4 3-a 리뷰 반영 · B4-001). `bulkSaveOrder.ts`의 `planChunkedSave`가 받은 순서(날짜순)와 대상자 묶음순을 이 값으로 견주고, 일괄 패널이
// 쓰기 상한(480)을 넘을 청크를 미리 안내한다.
//
// 저장 트랜잭션의 읽기(`server/schedules/scheduleSaveReads.ts`)를 그대로 센다 — 청크마다
//  - 고정 4(편집자 users · 점검 플래그 · 레이트리밋 버킷 · 공휴일 색인 — 해를 넘기면 색인 +1) + 대상자 문서 + 인력 문서(공백 포함) + 락(날짜 + 돌봄코치 연간),
//  - 근무자 축(공백 제외)·대상자 축의 [첫 날 − 2일, 끝 날 + 2일] 조회 — `in` 10개마다 쿼리 1건, 돌려준 문서 수(0건이어도 1). 문서는 넘겨받은
//    기존 근무 + **앞 청크들이 보낸 근무**(다 저장됐다고 본다). 한 근무가 두 축에 다 걸리면 두 번 센다(쿼리마다 과금된다),
//  - 겸직 주거코치 근무 쿼리(근무자 10명마다 1 — 주거코치 근무는 모른다고 보고 0건),
//  - 돌봄코치 (연도, 대상자)마다 연간 조회 1건(그 해 그 대상자의 돌봄코치 근무 수, 0건이어도 1),
//  - 대상자-월 캐시 write-through(3-4 3-b ②) — 청크의 (대상자, 달)이 `WRITE_THROUGH_MAX_CLIENT_MONTHS` 이하면 그 캐시 문서마다 1(대상자 묶음
//    청크). 캐시가 맞게 있으면 게이트(대상자마다 전월·당월·익월)를 더 읽고 저장자 재요청이 히트가 되지만 셈은 캐시가 없다고 본다.
// 쓰기는 커밋 전 쓰기 수(`assertScheduleTransactionWrites`)에서 형제 가산 재배분을 뺀 것 — 근무 2/건 + 락 + 조직 월 + 근무자 월 + 대상자 월 + 신호.
//
// 기존 근무를 빠짐없이 넘기면 가짜 DB로 잰 실제 라우트 읽기와 같다(`server/schedules/bulkSaveReads.test.ts`가 대조). 화면이 넘기는 것은 검증 조회로
// 받은 대상 월 ±1일이라 창 끝(±2일째)·담당 밖 근무는 빠진다 — 두 순서에서 똑같이 빠지는 것이 아니므로 비교는 근사다(빠진 몫이 작다고 본다).
import { chunkForInQuery } from "@/domain/shared/inQueryChunk";
import { occupiedDates, shiftDate } from "@/domain/shared/dateHelpers";
import { isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import { scheduleAttributedYears } from "@/domain/schedule/careCoachLimit";
import { MAX_SCHEDULE_BATCH_SIZE, MAX_SCHEDULE_TRANSACTION_WRITES } from "@/domain/schedule/scheduleMutation";
import { TYPE_A_SIBLING_DATE_PADDING } from "@/domain/schedule/typeABonusAllocation";
import { BULK_CHUNK_FIXED_READS, WRITES_PER_SAVED_SCHEDULE, writeThroughCacheReads } from "@/domain/schedule/bulkOperationCost";
import { hasAnnualLimit } from "@/domain/service/serviceRegistry";

/** 셈에 쓰는 근무 필드 — 쓰기 계약(`ScheduleWriteInput`)·CSV 행·저장된 근무(`Schedule`)가 모두 갖는다. */
export interface ChunkCostItem {
  id?: string;
  clientId: string;
  workerId: string;
  date: string;
  isOvernightEnd?: boolean;
  service?: string;
}

/** 청크 1건의 예상 — 대상자·근무자는 서로 다른 수(근무자는 공백 포함), 락은 날짜 + 돌봄코치 연간. */
export interface ChunkCost {
  items: number;
  clients: number;
  workers: number;
  locks: number;
  reads: number;
  /** 커밋 전 쓰기 수(형제 가산 재배분 제외) — `MAX_SCHEDULE_TRANSACTION_WRITES`(480)를 넘으면 서버가 409로 거부한다. */
  transactionWrites: number;
}

/** id(대상자·근무자)별 근무 — 창 안의 문서 수를 센다. */
class AxisIndex {
  private readonly byId = new Map<string, ChunkCostItem[]>();

  add(id: string, item: ChunkCostItem): void {
    const list = this.byId.get(id);
    if (list) list.push(item);
    else this.byId.set(id, [item]);
  }

  /** 한 쿼리(`in` ids · 날짜 범위)가 돌려줄 문서 수. */
  count(ids: readonly string[], from: string, to: string, filter?: (item: ChunkCostItem) => boolean): number {
    let total = 0;
    for (const id of ids) {
      for (const item of this.byId.get(id) ?? []) {
        if (item.date >= from && item.date <= to && (!filter || filter(item))) total += 1;
      }
    }
    return total;
  }
}

const distinct = (values: Iterable<string>) => [...new Set(values)];

/** 쿼리들의 과금 — 쿼리마다 max(1, 문서). */
function axisReads(index: AxisIndex, ids: string[], from: string, to: string): number {
  return chunkForInQuery(ids).reduce((sum, chunk) => sum + Math.max(1, index.count(chunk, from, to)), 0);
}

function lockIds(chunk: readonly ChunkCostItem[]): string[] {
  const locks = new Set<string>();
  for (const item of chunk) {
    occupiedDates(item).forEach((date) => locks.add(`date-${date}`));
    if (hasAnnualLimit(item.service ?? "")) scheduleAttributedYears(item).forEach((year) => locks.add(`annual-${year}-${item.clientId}`));
  }
  return [...locks];
}

function chunkTransactionWrites(chunk: readonly ChunkCostItem[], locks: number, clients: number): number {
  const months = distinct(chunk.map((item) => item.date.slice(0, 7)));
  const workerMonths = distinct(chunk.map((item) => `${item.workerId}|${item.date.slice(0, 7)}`));
  const clientMonths = distinct(chunk.map((item) => `${item.clientId}|${item.date.slice(0, 7)}`));
  return chunk.length * WRITES_PER_SAVED_SCHEDULE + locks + months.length + workerMonths.length + clientMonths.length + clients;
}

/** 청크 1건 — 두 색인에는 기존 근무와 앞 청크들이 보낸 근무가 들어 있다. */
function chunkCost(chunk: readonly ChunkCostItem[], byWorker: AxisIndex, byClient: AxisIndex): ChunkCost {
  const dates = chunk.map((item) => item.date).sort();
  const from = shiftDate(dates[0], -TYPE_A_SIBLING_DATE_PADDING);
  const to = shiftDate(dates[dates.length - 1], TYPE_A_SIBLING_DATE_PADDING);
  const clients = distinct(chunk.map((item) => item.clientId));
  const workers = distinct(chunk.map((item) => item.workerId));
  const realWorkers = workers.filter((id) => !isVacantWorkerId(id));
  const locks = lockIds(chunk).length;
  // 공휴일 색인 — [창 시작, 창 끝 + 1일]이 걸치는 해마다 1건(고정 4에 1건이 들어 있다).
  const holidayYears = new Set([from.slice(0, 4), shiftDate(to, 1).slice(0, 4)]).size;
  const annualReads = distinct(chunk
    .filter((item) => hasAnnualLimit(item.service ?? ""))
    .flatMap((item) => scheduleAttributedYears(item).map((year) => `${year}|${item.clientId}`)))
    .reduce((sum, key) => {
      const [year, clientId] = key.split("|");
      const docs = byClient.count([clientId], `${Number(year) - 1}-12-31`, `${year}-12-31`, (item) => hasAnnualLimit(item.service ?? ""));
      return sum + Math.max(1, docs);
    }, 0);
  const clientMonths = distinct(chunk.map((item) => `${item.clientId}|${item.date.slice(0, 7)}`)).length;
  const reads = BULK_CHUNK_FIXED_READS + (holidayYears - 1)
    + clients.length + workers.length + locks
    + axisReads(byWorker, realWorkers, from, to)
    + axisReads(byClient, clients, from, to)
    + chunkForInQuery(realWorkers).length
    + annualReads
    + writeThroughCacheReads(clientMonths);
  return {
    items: chunk.length,
    clients: clients.length,
    workers: workers.length,
    locks,
    reads,
    transactionWrites: chunkTransactionWrites(chunk, locks, clients.length),
  };
}

/**
 * `order` 그대로 150건씩 보낼 때 청크마다의 예상. `existing`은 이미 저장돼 있는 근무(같은 id는 한 번만 센다) — 넘기지 않으면 일괄
 * 안의 근무끼리만 센다.
 */
export function simulateChunkedSave(order: readonly ChunkCostItem[], existing: readonly ChunkCostItem[] = []): ChunkCost[] {
  const byWorker = new AxisIndex();
  const byClient = new AxisIndex();
  const seen = new Set<string>();
  const remember = (item: ChunkCostItem) => {
    if (item.id) {
      if (seen.has(item.id)) return;
      seen.add(item.id);
    }
    if (item.workerId && !isVacantWorkerId(item.workerId)) byWorker.add(item.workerId, item);
    if (item.clientId) byClient.add(item.clientId, item);
  };
  existing.forEach(remember);
  const costs: ChunkCost[] = [];
  for (let start = 0; start < order.length; start += MAX_SCHEDULE_BATCH_SIZE) {
    const chunk = order.slice(start, start + MAX_SCHEDULE_BATCH_SIZE);
    costs.push(chunkCost(chunk, byWorker, byClient));
    chunk.forEach(remember);
  }
  return costs;
}

export const totalChunkReads = (costs: readonly ChunkCost[]) => costs.reduce((sum, cost) => sum + cost.reads, 0);

/** 쓰기 상한(480)을 넘을 것으로 보이는 청크 — 1부터 센 차례. */
export function overWriteCapChunkNumbers(costs: readonly ChunkCost[]): number[] {
  return costs.flatMap((cost, index) => (cost.transactionWrites > MAX_SCHEDULE_TRANSACTION_WRITES ? [index + 1] : []));
}
