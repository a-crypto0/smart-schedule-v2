// src/domain/schedule/bulkOperationCost.ts
// 일괄 작업(지난달 복사·패턴 적용·이달 채우기)의 예상 읽기·쓰기 — 순수 계산.
//
// 왜 여기 있나(종합분석 B4-002 · B4-003): 월초에 전 대상자를 한 번에 채우면 한 조작이 일일 무료 한도(읽기 50,000·
// 쓰기 20,000) 부근을 쓴다. 적용 전에 "예상 읽기 N · 쓰기 M건"을 안내하려면(B4 §8 2-c) 화면과 `measure:read-budget`의
// 피크일 모델이 **같은 식**을 써야 한다 — 따로 적으면 둘 중 하나가 낡는다. 그래서 식을 여기 하나에 두고
//  - 화면 쪽 검증 조회의 축 선택(`prefersWholeRange`)은 `services/schedule-queries.service.ts`가 이 파일에서 가져다 쓰고,
//  - `scripts/lib/readBudgetModel.ts`(measure:read-budget)도 이 파일을 import한다.
// 검증 조회 추정은 `services/bulkOperationCost.reads.test.ts`가 실제 서비스 함수의 조회를 세어 ±20% 안인지 대조한다.
//
// ⚠️ 모든 값은 **추정**이다. 문서가 고르게 퍼져 있다고 보고(대상자·근무자당 평균), 근무 0건인 쿼리도 1읽기로 센다.
// 서버 저장 쪽(`estimateBulkSaveCost`)은 실제 라우트를 가짜 DB로 잰 계측(`server/schedules/bulkSaveReads.test.ts`)과 대조한다 —
// 쓰기 ±5% · 삭제 ±15%, 읽기는 공유 인력 몫을 넣지 않아 20~30% 적게 나온다(운영 실측은 계측기 뒤, B4 §8 2-a).
// 실제 항목이 있으면(일괄 패널) 평균 대신 청크를 그대로 셈한다 — `chunkedSaveCost.ts`의 `simulateChunkedSave`(보낼 순서 고르기·쓰기 상한 안내).
import { IN_QUERY_CHUNK_SIZE, RULES_CHECKED_IN_CHUNK_SIZE } from "@/domain/shared/inQueryChunk";
import { BY_CLIENTS_MAX_PER_REQUEST } from "@/domain/shared/batchLimits";
import {
  MAX_SCHEDULE_BATCH_SIZE,
  MAX_SCHEDULE_TRANSACTION_WRITES,
  WRITE_THROUGH_MAX_CLIENT_MONTHS,
} from "@/domain/schedule/scheduleMutation";
import { TYPE_A_SIBLING_DATE_PADDING } from "@/domain/schedule/typeABonusAllocation";

/**
 * 대상자 축이 활성 대상자의 이 비율 이상이면 축 조회보다 범위 1회 조회가 싸다.
 *
 * 축 조회는 대상자 축 + 근무자 축을 따로 읽어 **같은 근무가 두 번 과금**된다. 대상자 절반을 덮으면
 * 그들의 근무자 축이 나머지 대상자 근무까지 끌어와 합계가 월 전체를 넘는다(관리자 패턴 적용이
 * 월 ≈6,200건을 두 번 — ≈12,000건 — 읽던 경로). 범위 전체는 두 축의 상위 집합이라 판정은 같다.
 */
export const WIDE_AXIS_CLIENT_RATIO = 0.4;

/** 검증 조회가 축 대신 날짜 범위 1회로 읽는지 — 조회(`fetchSchedulesForRangeValidation`)와 추정이 같은 판정을 쓴다. */
export function prefersWholeRange(axes: { clientIds?: string[]; totalClients?: number } | undefined): boolean {
  const total = axes?.totalClients ?? 0;
  const clients = new Set((axes?.clientIds ?? []).filter(Boolean)).size;
  return total > 0 && clients >= total * WIDE_AXIS_CLIENT_RATIO;
}

/** 쿼리 1건의 읽기 — 돌려준 문서 수, 0건이어도 최소 1. */
export function queryReads(matched: number): number {
  return Math.max(1, Math.round(matched));
}

/**
 * id 축 조회(`in` 청크마다 쿼리 1건)의 읽기. 문서가 청크에 고르게 나뉜다고 보면 청크마다 max(1, 문서)라
 * 합은 max(청크 수, 문서 수)에 가깝다. id가 없으면 쿼리도 없다. 청크는 서버 트랜잭션이 10개, 브라우저 쿼리가
 * 9개(`RULES_CHECKED_IN_CHUNK_SIZE` — rules get() 예산, B5-024)다.
 */
export function axisQueryReads(ids: number, docs: number, chunkSize: number = IN_QUERY_CHUNK_SIZE): number {
  if (ids <= 0) return 0;
  return Math.max(Math.ceil(ids / chunkSize), Math.round(docs));
}

export type BulkOperationKind = "monthCopy" | "patternApply" | "voucherFill";

/** 패널을 열 때 나가는 검증 조회의 입력 — 달력이 이미 아는 평균값으로 채운다. */
export interface BulkValidationReadInput {
  kind: BulkOperationKind;
  /** 검증 스코프가 있는 사용자(사회복지사) — rules가 근무자 축을 거부하므로 스코프 전체의 월 범위를 읽는다. */
  scoped: boolean;
  /** 일괄 대상 대상자 수 — 지난달 복사는 고른 대상자, 패턴 적용은 패턴이 걸린 대상자. */
  clients: number;
  /** 그 근무를 맡은 지원인력 수(공석 제외) — 관리자 축 조회의 근무자 축. */
  workers: number;
  /** 이 사용자가 볼 수 있는 활성 대상자 수 — 관리자는 활성 대상자 전체(`totalClients`), 사회복지사는 검증 스코프 수. */
  visibleClients: number;
  /** 대상자 1명의 월 근무(평균). */
  perClientMonth: number;
  /** 지원인력 1명의 월 근무(평균, 다른 대상자 몫 포함). 모르면 대상자 평균과 같다고 본다. */
  perWorkerMonth?: number;
  daysInMonth: number;
  /** 단가표 연 문서 수(패턴 적용·이달 채우기의 `fetchUnitPricesByYear`). 모르면 0. */
  unitPriceDocs?: number;
  /** 돌봄코치 연간 한도 조회 — 대상자 수와 대상자당 연간 돌봄코치 근무(`fetchCareCoachAnnualSchedulesForClients`). */
  careCoachClients?: number;
  careCoachAnnualPerClient?: number;
}

interface BulkValidationReads {
  /** 지난달 원본(지난달 복사만). */
  source: number;
  /** 대상 월 ±1일 충돌 검사. */
  validation: number;
  /** 단가표·돌봄코치 연간. */
  reference: number;
  total: number;
}

/**
 * 패널을 열 때(그리고 돌봄코치·단가표 조회까지) 읽는 양 — `MonthCopyPanel`·`PatternApplyPanel`의 조회 그대로:
 *  - 원본: `fetchClientMonthSchedulesOnce(지난달, 고른 대상자)` — 대상자-월 서버 캐시(`clientMonthSnapshotReads`, 캐시가 맞을 때).
 *    예전 원본 쿼리(`clientId in` × 그 달)는 고른 대상자의 월 근무를 그대로 읽었다(3-4 3-a에서 바뀜).
 *  - 검증: `fetchSchedulesForMonthValidation` — 대상 월 ±1일. 사회복지사는 스코프 전체, 관리자는 대상자·근무자 두 축
 *    (같은 근무가 두 축에서 두 번 과금된다), 대상자가 `WIDE_AXIS_CLIENT_RATIO` 이상이면 범위 1회.
 *  - 이달 채우기는 달력이 이미 받은 근무를 쓰므로 검증 조회가 없다.
 */
export function estimateBulkValidationReads(input: BulkValidationReadInput): BulkValidationReads {
  const perWorkerMonth = input.perWorkerMonth ?? input.perClientMonth;
  const rangeFactor = (input.daysInMonth + 2) / input.daysInMonth;
  const source = input.kind === "monthCopy" ? clientMonthSnapshotReads(input.clients, input.scoped) : 0;

  let validation = 0;
  if (input.kind !== "voucherFill") {
    if (input.scoped) {
      validation = axisQueryReads(input.visibleClients, input.visibleClients * input.perClientMonth * rangeFactor, RULES_CHECKED_IN_CHUNK_SIZE);
    } else if (input.visibleClients > 0 && input.clients >= input.visibleClients * WIDE_AXIS_CLIENT_RATIO) {
      validation = queryReads(input.visibleClients * input.perClientMonth * rangeFactor);
    } else {
      validation = axisQueryReads(input.clients, input.clients * input.perClientMonth * rangeFactor, RULES_CHECKED_IN_CHUNK_SIZE)
        + axisQueryReads(input.workers, input.workers * perWorkerMonth * rangeFactor, RULES_CHECKED_IN_CHUNK_SIZE);
    }
  }

  // 지난달 복사는 단가표를 읽지 않는다(배정 금액 검사가 없다).
  const unitPrices = input.kind !== "monthCopy" && input.unitPriceDocs ? queryReads(input.unitPriceDocs) : 0;
  const careCoach = (input.careCoachClients ?? 0) * queryReads(input.careCoachAnnualPerClient ?? 0);
  const reference = unitPrices + careCoach;
  return { source, validation, reference, total: source + validation + reference };
}

/**
 * 대상자-월 캐시(`/api/schedules/by-clients`) 1명의 읽기 — 게이트 3(전월·당월·익월) + 캐시 문서 1, 미스면 그 대상자의
 * 월 ±1일 근무를 더 읽는다(`server/cache/reportCache.ts`). 저장 뒤 저장자 달력이 신호를 받아 다시 받는 몫이다.
 */
export const CLIENT_MONTH_CACHE_HIT_READS = 4;

export function clientMonthCacheMissReads(perClientMonth: number, daysInMonth: number): number {
  return CLIENT_MONTH_CACHE_HIT_READS + queryReads(perClientMonth * (daysInMonth + 2) / daysInMonth);
}

/**
 * 대상자 n명의 한 달을 대상자-월 캐시로 받는 서버 읽기(캐시가 맞을 때) — 지난달 복사 원본(`fetchClientMonthSchedulesOnce`).
 * `/api/schedules/by-clients` 30명 요청마다 편집자 users 1 + 관리자는 활성 대상자 요약 1(`knownClientIds`) · 사회복지사는 대상자 문서
 * 인가 n건, 대상자마다 게이트 3 · 캐시 1. 안 맞는 대상자는 그 월 근무(`clientMonthCacheMissReads`)를 더 읽고 캐시를 1건 쓴다.
 */
export function clientMonthSnapshotReads(clients: number, scoped: boolean): number {
  if (clients <= 0) return 0;
  const requests = Math.ceil(clients / BY_CLIENTS_MAX_PER_REQUEST);
  return requests * (scoped ? 1 : 2) + (scoped ? clients : 0) + clients * CLIENT_MONTH_CACHE_HIT_READS;
}

/**
 * 저장 청크 1건의 고정 읽기 — `routes/schedules.ts` POST가 근무 수와 무관하게 읽는 문서.
 * 편집자 users 1 · 점검 플래그 1 · 레이트리밋 버킷 1 · 공휴일 색인 1(해를 넘기면 2).
 * (`scripts/schedule-api-load-core.js`의 `SINGLE_SAVE_FIXED_READ_ITEMS` 중 근무 수와 무관한 항목과 같다.)
 */
export const BULK_CHUNK_FIXED_READS = 4;

/** 근무 1건의 쓰기 — 근무 문서 1 + 감사 로그 1(`routes/schedules.ts` POST `pendingWrites`). */
export const WRITES_PER_SAVED_SCHEDULE = 2;

/** 청크 1건의 트랜잭션 밖 쓰기 — 레이트리밋 버킷 1(`consumeMutationRateLimit`). */
const BULK_CHUNK_FIXED_WRITES = 1;

interface BulkSaveCostInput {
  /** 저장할 근무 수. */
  items: number;
  /**
   * 청크 구성 — grouped(대상자 묶음별, 기본) · date(날짜순). `planChunkedSave`는 묶음순이 서버 읽기를 늘리면, 그리고 대상자가 서로 얽혀
   * 묶음을 나눌 수 없으면 날짜순으로 보낸다 — 그때 청크는 날짜가 이어진 구간이라 대상자·근무자가 많다(각 ≈50명이면 쓰기 상한 — 아래 `overWriteCapChunks`).
   */
  order?: "grouped" | "date";
  /** 저장할 근무의 대상자 수·지원인력 수(공석 제외). */
  clients: number;
  workers: number;
  daysInMonth: number;
  /** 대상 월에 이미 있는 근무 — 대상자 1명·지원인력 1명의 평균(새 달이면 0). */
  existingPerClientMonth?: number;
  existingPerWorkerMonth?: number;
}

interface BulkSaveCost {
  chunks: number;
  reads: number;
  writes: number;
  /** 날짜 락 delete — Spark에서 쓰기와 따로 세는 삭제 한도(20,000/일)에 든다. */
  deletes: number;
  /**
   * 트랜잭션 쓰기 상한(`MAX_SCHEDULE_TRANSACTION_WRITES` 480)을 넘을 것으로 보이는 청크 수 — 서버가 409
   * `schedule-batch-writes-exceeded`로 거부한다. 청크 하나에 대상자·근무자가 많으면(각 ≈50명 — 근무 300 + 락 + 근무자 게이트 + 대상자
   * 게이트·신호 > 480) 넘는다. 묶음순(grouped)은 청크마다 대상자가 몇 명뿐이라 대개 0이고, 날짜순(date — 대상자가 서로 얽혀 묶음을
   * 나눌 수 없는 센터)은 대상자 ≈50명부터 넘는다 — 그래서 월초 일괄은 30명 묶음으로 넣는다. 150건 이하 한 요청은 대상자 전원이 한 청크다.
   */
  overWriteCapChunks: number;
}

/**
 * 한 달 안의 저장 청크 하나가 트랜잭션에서 내는 쓰기 — 라우트 POST의 `assertScheduleTransactionWrites` 합에서 형제 갱신을
 * 0으로 본 것: 근무 2/건 + 락 + 캐시 무효화 계획(`planScheduleCacheBumps` — 조직 월 1 + 근무자 월 + 대상자 월 + 신호)
 * + 고쳐 쓴 대상자-월 캐시(`patchedCaches` — write-through, 건당 1. 라우트는 상한에 남은 몫만큼만 고치므로 이 항이 쓰기 상한 초과를
 * 만들지는 않는다 — 상한 판정은 이 항 없이 한다).
 * 라우트가 조직 월 게이트를 날짜 수로 세던 때(A3-022)는 여기도 구간 일수를 더했다 — 계획 함수로 다시 세어 대조하는
 * 테스트(`server/schedules/scheduleCacheBumps.test.ts`)가 둘이 다시 갈라지지 않게 막는다.
 */
export function singleMonthChunkTransactionWrites(chunk: {
  items: number;
  locks: number;
  /** 청크에 나오는 서로 다른 대상자·근무자 수. */
  clients: number;
  workers: number;
  /** 고쳐 쓴 대상자-월 캐시 수(기본 0 — 캐시가 없거나 낡았으면 무효화만). */
  patchedCaches?: number;
}): number {
  return chunk.items * WRITES_PER_SAVED_SCHEDULE + chunk.locks + 1 + chunk.workers + chunk.clients * 2 + (chunk.patchedCaches ?? 0);
}

/**
 * 저장 청크 1건이 대상자-월 캐시 write-through로 더 읽는 캐시 문서 — 청크의 (대상자, 달)이 상한 이하면 그 수(대상자 묶음 청크), 넘으면 0
 * (`server/schedules/clientMonthWriteThrough.ts`). 캐시가 맞게 있으면 게이트(대상자마다 전월·당월·익월 3)를 더 읽는 대신 저장자 달력의
 * 재요청이 미스(그 대상자 한 달) 대신 히트가 된다 — 일괄 셈은 캐시가 없다고 본다(새로 채우는 달은 대개 그렇다).
 */
export function writeThroughCacheReads(clientMonths: number): number {
  return clientMonths > 0 && clientMonths <= WRITE_THROUGH_MAX_CLIENT_MONTHS ? clientMonths : 0;
}

/** 청크 1건의 구성(평균) — 대상자·근무자 수, 날짜 락, 두 축이 다시 읽는 문서. */
interface ChunkShape {
  clients: number;
  workers: number;
  locks: number;
  clientAxisDocs: number;
  workerAxisDocs: number;
}

/** 청크에 등장하는 서로 다른 id 수의 기댓값 — 근무가 id마다 고르게 퍼져 있으면 `n·(1 − e^(−q/n))`. */
function distinctInChunk(population: number, chunkItems: number): number {
  if (population <= 0 || chunkItems <= 0) return 0;
  return population * (1 - Math.exp(-chunkItems / population));
}

/**
 * 대상자 묶음순 청크 — 대상자 몇 명의 한 달(대상자마다 근무가 이어지고, 경계의 대상자 하나는 두 청크에 걸친다). 150건 이하는 한 요청이라
 * 대상자 전원이 한 청크다. 두 축은 그 대상자·근무자의 [첫 날 − 2일, 끝 날 + 2일](한 달 + 4일)을 읽는다 — 지난달 끝 2일(지난달 복사의
 * 원본 — 대개 차 있다) · 대상 월에 이미 있던 근무 · 경계 대상자가 앞 청크에서 저장한 몫(평균 절반).
 */
function groupedChunkShape(input: BulkSaveCostInput, items: number, chunks: number, index: number, chunkItems: number): ChunkShape {
  const clientCount = Math.max(1, input.clients);
  const perClient = items / clientCount;
  const perClientDay = perClient / input.daysInMonth;
  const windowDays = input.daysInMonth + TYPE_A_SIBLING_DATE_PADDING * 2;
  const clients = Math.min(input.clients, chunkItems / perClient + (chunks > 1 ? 1 : 0));
  const workers = Math.min(input.workers, clients * (input.workers / clientCount));
  const previousMonthTail = clients * perClientDay * TYPE_A_SIBLING_DATE_PADDING;
  const splitClientSaved = index === 0 ? 0 : perClient / 2;
  return {
    clients,
    workers,
    // 대상자의 근무는 그 달에 퍼져 있어 청크가 한 달을 잡는다 — 날짜 락은 그 달 일수 + 자정 넘김 1.
    locks: input.daysInMonth + 1,
    clientAxisDocs: clients * ((input.existingPerClientMonth ?? 0) / input.daysInMonth) * windowDays + previousMonthTail + splitClientSaved,
    workerAxisDocs: workers * ((input.existingPerWorkerMonth ?? 0) / input.daysInMonth) * windowDays + previousMonthTail + splitClientSaved,
  };
}

/**
 * 날짜순 청크 — 날짜가 이어진 구간(계획이 날짜로 정렬돼 있다). 대상자·근무자는 구간에 든 만큼(대개 거의 전원), 두 축은 구간 ± 2일을
 * 읽는다 — 기존 근무 + 앞 청크가 막 저장한 근무 중 창 앞쪽 여유(2일)에 드는 것.
 */
function dateChunkShape(input: BulkSaveCostInput, items: number, index: number, chunkItems: number): ChunkShape {
  const perDay = items / input.daysInMonth;
  const spanDays = Math.min(input.daysInMonth, Math.max(1, Math.ceil(chunkItems / perDay)));
  const windowDays = spanDays + TYPE_A_SIBLING_DATE_PADDING * 2;
  const clients = distinctInChunk(input.clients, chunkItems);
  const workers = distinctInChunk(input.workers, chunkItems);
  const savedInWindow = index === 0 ? 0 : Math.min(index * MAX_SCHEDULE_BATCH_SIZE, perDay * TYPE_A_SIBLING_DATE_PADDING);
  return {
    clients,
    workers,
    locks: spanDays + 1,
    clientAxisDocs: clients * ((input.existingPerClientMonth ?? 0) / input.daysInMonth) * windowDays + savedInWindow,
    workerAxisDocs: workers * ((input.existingPerWorkerMonth ?? 0) / input.daysInMonth) * windowDays + savedInWindow,
  };
}

/**
 * 일괄 저장(`saveSchedulesBatch` — 150건씩 독립 요청)의 서버 읽기·쓰기. 청크 구성은 `order`(기본 grouped — 대상자 묶음별, 3-4 3-a)이고
 * 청크마다:
 *  - 읽기: 고정 4 + 대상자·근무자 문서 + 날짜 락 + 두 축의 [첫 날 − 2일, 끝 날 + 2일] 근무 + 코치 근무 쿼리(근무자 10명마다 최소 1)
 *    + 대상자-월 캐시 문서(`writeThroughCacheReads` — 대상자가 상한 이하인 청크).
 *  - 쓰기: 근무 2/건 + 게이트(조직 월 1 + 근무자·대상자 월마다 1) + 신호(대상자마다 1) + 레이트리밋 1.
 *  - 삭제: 날짜 락.
 * 넣지 않은 것: 형제 가산 재배분(건당 쓰기 2 — 빈 날에 채우는 일괄에서는 드물다), 돌봄코치 연간 조회, 여러 대상자를 맡는 인력(주간활동·
 * 토요일 대체 등)이 앞 청크에 저장한 다른 대상자 몫(근무자 축). 그래서 공유 인력이 많으면 실제보다 적게 나온다 — 가짜 DB 계측
 * (`server/schedules/bulkSaveReads.test.ts`)과 대조한 차이는 그 테스트에 있다. ⚠️ 이 식은 인력 1명이 대상자 ≈1명(근무자 ÷ 대상자)을 맡는다고
 * 본다 — 여러 대상자를 다른 날 맡는 인력이 많으면 묶음순 청크가 그 인력의 한 달을 거듭 읽어 날짜순보다 많아질 수 있고, 그때 실제 저장은
 * 날짜순으로 나간다(`planChunkedSave`가 항목으로 셈해 고른다 — 서버 읽기는 둘 중 적은 쪽).
 */
export function estimateBulkSaveCost(input: BulkSaveCostInput): BulkSaveCost {
  const items = Math.max(0, Math.round(input.items));
  if (items === 0) return { chunks: 0, reads: 0, writes: 0, deletes: 0, overWriteCapChunks: 0 };
  const chunks = Math.ceil(items / MAX_SCHEDULE_BATCH_SIZE);

  let reads = 0;
  let writes = 0;
  let deletes = 0;
  let overWriteCapChunks = 0;
  for (let index = 0; index < chunks; index += 1) {
    const chunkItems = Math.min(MAX_SCHEDULE_BATCH_SIZE, items - index * MAX_SCHEDULE_BATCH_SIZE);
    const shape = input.order === "date"
      ? dateChunkShape(input, items, index, chunkItems)
      : groupedChunkShape(input, items, chunks, index, chunkItems);
    const clients = Math.round(shape.clients);
    const workers = Math.round(shape.workers);
    reads += BULK_CHUNK_FIXED_READS
      + clients + workers
      + shape.locks
      + axisQueryReads(clients, shape.clientAxisDocs)
      + axisQueryReads(workers, shape.workerAxisDocs)
      + Math.ceil(workers / IN_QUERY_CHUNK_SIZE)
      // 청크는 한 달 안이라 (대상자, 달) = 대상자 수.
      + writeThroughCacheReads(clients);
    writes += chunkItems * WRITES_PER_SAVED_SCHEDULE + 1 + workers + clients + clients + BULK_CHUNK_FIXED_WRITES;
    deletes += shape.locks;
    // 라우트의 `assertScheduleTransactionWrites` 합과 같은 항목(청크는 한 달 안이다).
    const transactionWrites = singleMonthChunkTransactionWrites({ items: chunkItems, locks: shape.locks, clients, workers });
    if (transactionWrites > MAX_SCHEDULE_TRANSACTION_WRITES) overWriteCapChunks += 1;
  }
  return { chunks, reads: Math.round(reads), writes: Math.round(writes), deletes, overWriteCapChunks };
}
