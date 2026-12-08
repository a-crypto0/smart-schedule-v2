// src/domain/schedule/bulkOperationCost.test.ts
// 일괄 작업 예상 건수의 식을 고정한다 — 청크 수·쓰기 항목은 routes/schedules.ts POST 그대로여야 한다(B4-002).
import { describe, expect, it } from "vitest";
import {
  MAX_SCHEDULE_BATCH_SIZE,
  MAX_SCHEDULE_TRANSACTION_WRITES,
  WRITE_THROUGH_MAX_CLIENT_MONTHS,
} from "@/domain/schedule/scheduleMutation";
import {
  WIDE_AXIS_CLIENT_RATIO,
  axisQueryReads,
  clientMonthCacheMissReads,
  clientMonthSnapshotReads,
  estimateBulkSaveCost,
  estimateBulkValidationReads,
  prefersWholeRange,
  queryReads,
  singleMonthChunkTransactionWrites,
  writeThroughCacheReads,
} from "./bulkOperationCost";

const base = {
  kind: "monthCopy" as const,
  scoped: false,
  workers: 10,
  visibleClients: 100,
  perClientMonth: 30,
  daysInMonth: 30,
};

describe("쿼리 과금", () => {
  it("0건 쿼리도 1읽기, `in` 청크 10개마다 쿼리 1건", () => {
    expect(queryReads(0)).toBe(1);
    expect(queryReads(12.4)).toBe(12);
    expect(axisQueryReads(0, 0)).toBe(0);
    expect(axisQueryReads(25, 0)).toBe(3);
    expect(axisQueryReads(25, 400)).toBe(400);
  });

  it("브라우저 검증 조회는 rules get() 예산 때문에 9개마다 쿼리 1건이다(B5-024)", () => {
    expect(axisQueryReads(10, 0, 9)).toBe(2);
    // 사회복지사 스코프 10명, 근무 0건 — 청크 2개(9 + 1)라 0건 쿼리 2읽기.
    const empty = estimateBulkValidationReads({ ...base, scoped: true, clients: 1, visibleClients: 10, perClientMonth: 0 });
    expect(empty.validation).toBe(2);
    // 관리자 두 축도 같다 — 대상자 10명 2건 + 근무자 10명 2건.
    const admin = estimateBulkValidationReads({ ...base, clients: 10, workers: 10, perClientMonth: 0 });
    expect(admin.validation).toBe(4);
  });
});

describe("estimateBulkValidationReads", () => {
  it("관리자는 대상자가 활성의 40% 미만이면 두 축을, 이상이면 월 범위 1회를 읽는다(prefersWholeRange와 같은 경계)", () => {
    const below = Math.ceil(100 * WIDE_AXIS_CLIENT_RATIO) - 1;
    const atBoundary = Math.ceil(100 * WIDE_AXIS_CLIENT_RATIO);
    expect(prefersWholeRange({ clientIds: Array.from({ length: below }, (_, i) => `c${i}`), totalClients: 100 })).toBe(false);
    expect(prefersWholeRange({ clientIds: Array.from({ length: atBoundary }, (_, i) => `c${i}`), totalClients: 100 })).toBe(true);

    const axes = estimateBulkValidationReads({ ...base, clients: below });
    const whole = estimateBulkValidationReads({ ...base, clients: atBoundary });
    // 축: 대상자 39명 × 30 × 32/30 + 근무자 10명 × 30 × 32/30 = 1,248 + 320
    expect(axes.validation).toBe(1248 + 320);
    // 범위: 활성 100명 × 30 × 32/30 — 고른 대상자 수와 무관하다.
    expect(whole.validation).toBe(3200);
    // 원본(지난달)은 고른 대상자만 대상자-월 캐시로 — 요청(30명) 2건 × (users + 활성 대상자 요약) + 대상자마다 4.
    expect(whole.source).toBe(2 * 2 + atBoundary * 4);
  });

  it("사회복지사는 고른 대상자와 무관하게 검증 스코프 전체의 월 범위를 읽는다(근무자 축 없음)", () => {
    const one = estimateBulkValidationReads({ ...base, scoped: true, clients: 1, visibleClients: 20 });
    const many = estimateBulkValidationReads({ ...base, scoped: true, clients: 15, visibleClients: 20 });
    expect(one.validation).toBe(many.validation);
    expect(one.validation).toBe(640);
  });

  it("패턴 적용은 원본을 읽지 않고, 이달 채우기는 검증 조회가 없다 — 둘 다 단가표를 읽는다", () => {
    const pattern = estimateBulkValidationReads({ ...base, kind: "patternApply", clients: 5, unitPriceDocs: 40 });
    expect(pattern.source).toBe(0);
    expect(pattern.reference).toBe(40);
    const fill = estimateBulkValidationReads({ ...base, kind: "voucherFill", clients: 5, unitPriceDocs: 40 });
    expect(fill).toMatchObject({ source: 0, validation: 0, total: 40 });
    // 돌봄코치 연간 — 대상자마다 쿼리 1건.
    const care = estimateBulkValidationReads({ ...base, clients: 5, careCoachClients: 3, careCoachAnnualPerClient: 0 });
    expect(care.reference).toBe(3);
  });
});

describe("estimateBulkSaveCost", () => {
  it("근무가 없으면 요청도 없다", () => {
    expect(estimateBulkSaveCost({ items: 0, clients: 0, workers: 0, daysInMonth: 30 }))
      .toEqual({ chunks: 0, reads: 0, writes: 0, deletes: 0, overWriteCapChunks: 0 });
  });

  it("150건마다 독립 요청 — 151건이면 청크 2", () => {
    expect(estimateBulkSaveCost({ items: MAX_SCHEDULE_BATCH_SIZE, clients: 5, workers: 5, daysInMonth: 30 }).chunks).toBe(1);
    expect(estimateBulkSaveCost({ items: MAX_SCHEDULE_BATCH_SIZE + 1, clients: 5, workers: 5, daysInMonth: 30 }).chunks).toBe(2);
  });

  it("대상자 1명 한 달(30건) — 쓰기는 근무 2/건 + 게이트·신호·레이트리밋, 락은 일수 + 자정 넘김 1", () => {
    const cost = estimateBulkSaveCost({ items: 30, clients: 1, workers: 1, daysInMonth: 30 });
    // 근무 30 × 2 + 조직 월 1 + 근무자 월 1 + 대상자 월 1 + 신호 1 + 레이트리밋 1
    expect(cost.writes).toBe(60 + 5);
    expect(cost.deletes).toBe(31);
    // 고정 4 + 대상자·근무자 문서 2 + 락 31 + 두 축의 지난달 끝 2일(하루 1건 × 2) 2·2 + 빈 코치 쿼리 1
    // + 대상자-월 캐시 문서 1(write-through — 대상자 1명이라 상한 안, 캐시는 없다고 본다).
    expect(cost.reads).toBe(4 + 2 + 31 + 2 + 2 + 1 + 1);
  });

  it("150건 넘으면 청크가 대상자 몇 명의 한 달 — 경계 대상자는 앞 청크에서 저장한 몫(절반)을 두 축에서 다시 읽는다", () => {
    // 300건 · 대상자 10명(각 30건) → 청크마다 대상자 150 ÷ 30 + 경계 1 = 6명, 근무자 6명, 락 31.
    // 청크 1: 고정 4 + 문서 6·6 + 락 31 + 두 축 지난달 끝 6 × 1 × 2 = 12·12 + 코치 1 + 대상자-월 캐시 문서 6 = 78.
    // 청크 2: 같은 것 + 경계 대상자의 앞 청크 몫 15건을 두 축에서 = 78 + 30 = 108.
    const two = estimateBulkSaveCost({ items: 300, clients: 10, workers: 10, daysInMonth: 30 });
    expect(two.chunks).toBe(2);
    expect(two.reads).toBe(78 + 108);
    // 쓰기: 근무 600 + 청크마다(조직 월 1 + 근무자 6 + 대상자 6 + 신호 6 + 레이트리밋 1) = 20 × 2.
    expect(two.writes).toBe(600 + 40);
  });

  it("센터 전체 한 달(6,000건 · 대상자 130 · 인력 120) — 묶음순이면 청크마다 대상자 ≈5명이라 쓰기 상한 안, 날짜순(서로 얽힌 센터)이면 모든 청크가 넘는다", () => {
    const whole = estimateBulkSaveCost({ items: 6000, clients: 130, workers: 120, daysInMonth: 30 });
    expect(whole.chunks).toBe(40);
    expect(whole.overWriteCapChunks).toBe(0);
    // 근무 12,000 + 청크마다 게이트·신호·레이트리밋 ≈18 — 날짜순(청크마다 대상자 ≈89명)은 ≈22,000이다.
    expect(whole.writes).toBeLessThan(12_800);
    // 대상자가 서로 얽혀 묶음을 나눌 수 없으면 날짜순으로 나간다 — 근무 300 + 게이트·신호 ≈264로 40청크가 다 넘는다(그래서 30명 묶음).
    const tangled = estimateBulkSaveCost({ items: 6000, clients: 130, workers: 120, daysInMonth: 30, order: "date" });
    expect(tangled.overWriteCapChunks).toBe(40);
    expect(tangled.writes).toBeGreaterThan(20_000);
    // 30명 묶음(≈1,380건)은 날짜순으로 나가도 청크마다 대상자 ≈30명이라 상한 안이다.
    expect(estimateBulkSaveCost({ items: 1380, clients: 30, workers: 30, daysInMonth: 30, order: "date" }).overWriteCapChunks).toBe(0);
    expect(MAX_SCHEDULE_TRANSACTION_WRITES).toBe(480);
  });

  it("날짜순 청크(order: date) — 구간 일수만큼 락, 앞 청크가 막 저장한 근무가 다음 청크의 창(앞 2일)에 들어 두 축에서 읽힌다", () => {
    // 300건 = 하루 10건, 청크마다 15일 구간. 청크 1: 고정 4 + 대상자·근무자 10·10 + 락 16 + 빈 두 축 2 + 코치 1 = 43.
    // 청크 2는 앞 청크의 마지막 2일(20건)을 대상자 축·근무자 축에서 한 번씩 더 읽는다: 43 − 2 + 40 = 81.
    const two = estimateBulkSaveCost({ items: 300, clients: 10, workers: 10, daysInMonth: 30, order: "date" });
    expect(two.reads).toBe(43 + 81);
    expect(two.deletes).toBe(16 + 16);
    // 조직 월 게이트는 청크마다 1건이다 — 구간 일수로 세면 상한 근처 묶음을 거부될 것으로 잘못 안내한다(A3-022).
    // 464건·58명: 꽉 찬 청크(150건·구간 10일)가 근무 300 + 락 11 + 조직 월 1 + 근무자 ≈54 + 대상자 ≈54×2 = 474로 상한 안이다.
    expect(estimateBulkSaveCost({ items: 464, clients: 58, workers: 58, daysInMonth: 30, order: "date" }).overWriteCapChunks).toBe(0);
    expect(estimateBulkSaveCost({ items: 61 * 12, clients: 61, workers: 61, daysInMonth: 30, order: "date" }).overWriteCapChunks).toBe(0);
  });

  it("150건 이하 한 요청은 대상자 전원이 한 청크 — 대상자가 많으면 쓰기 상한을 넘는 청크로 센다(조직 월 게이트는 1건, A3-022)", () => {
    // 150건 · 49명: 근무 300 + 락 31 + 조직 월 1 + 근무자 49 + 대상자 49 × 2 = 479 — 상한 안(조직 월을 일수로 세면 509로 넘는다).
    expect(estimateBulkSaveCost({ items: 150, clients: 49, workers: 49, daysInMonth: 30 }).overWriteCapChunks).toBe(0);
    // 50명이면 482 — 넘는다.
    expect(estimateBulkSaveCost({ items: 150, clients: 50, workers: 50, daysInMonth: 30 }).overWriteCapChunks).toBe(1);
  });

  it("청크 1개의 트랜잭션 쓰기 = 근무 2/건 + 락 + 조직 월 1 + 근무자 월 + 대상자 월·신호 (+ 고쳐 쓴 대상자-월 캐시)", () => {
    expect(singleMonthChunkTransactionWrites({ items: 150, locks: 16, clients: 46, workers: 46 }))
      .toBe(300 + 16 + 1 + 46 + 46 * 2);
    expect(singleMonthChunkTransactionWrites({ items: 150, locks: 31, clients: 4, workers: 4, patchedCaches: 4 }))
      .toBe(300 + 31 + 1 + 4 + 4 * 2 + 4);
  });

  it("대상자-월 캐시 write-through 읽기 — (대상자, 달)이 상한 이하인 청크만 캐시 문서마다 1", () => {
    expect(writeThroughCacheReads(0)).toBe(0);
    expect(writeThroughCacheReads(1)).toBe(1);
    expect(writeThroughCacheReads(WRITE_THROUGH_MAX_CLIENT_MONTHS)).toBe(WRITE_THROUGH_MAX_CLIENT_MONTHS);
    expect(writeThroughCacheReads(WRITE_THROUGH_MAX_CLIENT_MONTHS + 1)).toBe(0);
    // 날짜순 청크(대상자 ≈10명 이상)는 캐시를 읽지 않는다 — 위 날짜순 셈(43 + 81)에 이 항이 없다.
    expect(WRITE_THROUGH_MAX_CLIENT_MONTHS).toBe(8);
  });
});

describe("clientMonthSnapshotReads — 지난달 복사 원본(대상자-월 캐시)", () => {
  it("30명 요청마다 users 1(관리자는 + 활성 대상자 요약 1, 사회복지사는 + 대상자 문서 인가), 대상자마다 게이트 3 + 캐시 1", () => {
    expect(clientMonthSnapshotReads(0, false)).toBe(0);
    expect(clientMonthSnapshotReads(30, false)).toBe(2 + 120);
    expect(clientMonthSnapshotReads(31, false)).toBe(4 + 124);
    expect(clientMonthSnapshotReads(15, true)).toBe(1 + 15 + 60);
    // 예전 원본 쿼리는 대상자 × 월 근무(30명 × 30건 = 900) — 맞는 캐시는 그 1/7쯤이다.
    expect(clientMonthSnapshotReads(30, false)).toBeLessThan(900 / 7);
  });
});

describe("clientMonthCacheMissReads", () => {
  it("게이트 3 + 캐시 1 + 그 대상자의 월 ±1일 근무", () => {
    expect(clientMonthCacheMissReads(30, 30)).toBe(4 + 32);
    expect(clientMonthCacheMissReads(0, 30)).toBe(5);
  });
});
