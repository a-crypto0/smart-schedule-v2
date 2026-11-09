/* eslint-env node */
// scripts/schedule-api-load-core.js
/*
 * measure:schedule-api의 순수 계산 — 근무 저장(/api/schedules POST) 1건이 **실제로 읽는 범위**를 모델링한다.
 *
 * 왜 다시 짰나(종합분석 A7-001): 예전 모델은 "단일 변경 읽기"를 월±1일 **조직 전체** 근무 + 코치 근무 +
 * 대상자별 연간 돌봄코치 최대로 잡아, 운영 규모(그 달 ≈6,000건)에서는 단일 변경 판정(기준 1,000)이 늘
 * 실패하고 대표 일 읽기(기준 35,000)는 늘 통과했다. 실제 저장은 근무자·대상자 축의 좁은 창만 읽는다.
 *
 * 저장 경로(src/server/routes/schedules.ts POST)가 읽는 것:
 *  - readScopedSchedules(src/server/schedules/scheduleTransaction.ts): `workerId in [청크]`·`clientId in [청크]`
 *    각각 + 날짜 [D−2, D+2]. 청크마다 쿼리 1건이고, 쿼리는 돌려준 문서 수만큼(0건이어도 1) 과금된다.
 *  - readCoachShiftSlots: 같은 근무자 id로 houseCoachShifts를 같은 창에서(겸직이 아니면 0건 → 1읽기).
 *  - 돌봄코치면 대상자의 연간 돌봄코치(전년 12/31 ~ 그해 12/31) 전부.
 *  - 그 밖의 고정 문서(레이트리밋·대상자·근무자·락·공휴일 색인) — SINGLE_SAVE_FIXED_READS.
 *
 * ⚠️ 정본은 TS다. .js 운영 스크립트는 TS 모듈을 import할 수 없어 아래 두 상수를 **미러**한다.
 * tests/scripts/scheduleApiLoadModel.test.ts가 TS 상수를 import해 대조하므로 어긋나면 테스트가 깨진다.
 */

/** 저장 창의 앞뒤 여유 일수 ← src/domain/schedule/typeABonusAllocation.ts `TYPE_A_SIBLING_DATE_PADDING`. */
const SAVE_PATH_DATE_PADDING = 2;
/** `in` 쿼리 한 건에 넣는 id 수 ← src/domain/shared/inQueryChunk.ts `IN_QUERY_CHUNK_SIZE`. */
const IN_QUERY_CHUNK_SIZE = 10;
const CARE_COACH_SERVICE = "돌봄코치";

/**
 * 창 쿼리 밖의 고정 읽기(최악 경우) — 레이트리밋 1 + 수정 시 기존 근무 1 + 대상자 1 + 근무자 1
 * + 날짜 락 2(자정 넘김) + 공휴일 색인 2(창이 해를 넘길 때). 새 근무 1건은 보통 5다.
 */
const SINGLE_SAVE_FIXED_READS = 8;
/** 돌봄코치만 더하는 고정 읽기 — 연간 락 2(해를 넘기는 야간) + 이듬해 연간 쿼리의 최소 1. */
const CARE_COACH_EXTRA_FIXED_READS = 3;

/** measure-read-budget.js의 저장 항목 가정 — "근무 1건당 약 30읽기"(서버 + 브라우저 검증). */
const BUDGET_MODEL_READS_PER_SAVE = 30;
/**
 * 일반 저장(돌봄코치 제외)의 P95 상한. 가장 바쁜 표본의 P95가 일일 모델 가정의 2배를 넘으면
 * measure:read-budget의 저장 항목이 실제보다 크게 낮다는 뜻이다 — 게이트를 풀지 말고 모델부터 고친다.
 * (정상 데이터 — 근무자·대상자 하루 1~4건 — 는 고정 8 + 창 2축 10~20씩 ≈ 30~50이다.)
 */
const SINGLE_SAVE_READ_P95_LIMIT = BUDGET_MODEL_READS_PER_SAVE * 2;
/**
 * 단건 저장 1회의 최악(돌봄코치 연간 조회 포함) 상한 — 무료 한도 50,000/일의 1%.
 * 클릭 한 번이 하루 몫의 1%를 넘으면 실패한다. 가장 큰 항은 돌봄코치 연간 조회라 연말로 갈수록 커진다
 * (대상자당 월 15~30건 × 12). 넘으면 연간 사용량을 집계 문서로 접는 방향을 검토한다.
 */
const SINGLE_SAVE_READ_MAX_LIMIT = 500;
/** 축마다 창을 재는 표본 수(그 달 근무가 가장 많은 순). 측정 자체의 읽기 = 표본 × 표본 날짜 수. */
const DEFAULT_SAMPLE_SIZE = 20;

function pad2(value) {
  return String(value).padStart(2, "0");
}

function shiftDate(date, days) {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

function monthRange(year, month) {
  const monthStart = `${year}-${pad2(month)}-01`;
  const nextMonth = month === 12 ? `${year + 1}-01-01` : `${year}-${pad2(month + 1)}-01`;
  return { monthStart, monthEnd: shiftDate(nextMonth, -1) };
}

/** 날짜 D 근무 1건을 저장할 때의 조회 창 — routes/schedules.ts의 minDate·maxDate와 같다. */
function saveWindow(date) {
  return { start: shiftDate(date, -SAVE_PATH_DATE_PADDING), end: shiftDate(date, SAVE_PATH_DATE_PADDING) };
}

/** 그 달 어느 날을 저장하든 창이 들어가는 범위 — 표본을 고르는 월 건수를 이 범위로 센다. */
function saveScopeRange(year, month) {
  const { monthStart, monthEnd } = monthRange(year, month);
  return { start: saveWindow(monthStart).start, end: saveWindow(monthEnd).end };
}

/**
 * 표본 저장 날짜 — 1일부터 창 길이(2×여유+1)만큼 띄워 그 달의 모든 날이 어느 창엔가 들게 한다
 * (31일 달이면 1·6·11·16·21·26·31일). 마지막 창이 말일에 못 미치면(30일 달의 29·30일) 말일을 더한다 —
 * 그 두 창은 겹치지만 표본은 저장 1건씩의 독립 시나리오라 겹쳐도 된다.
 */
function sampleSaveDates(year, month) {
  const { monthStart, monthEnd } = monthRange(year, month);
  const dates = [];
  for (let date = monthStart; date <= monthEnd; date = shiftDate(date, SAVE_PATH_DATE_PADDING * 2 + 1)) {
    dates.push(date);
  }
  if (saveWindow(dates[dates.length - 1]).end < monthEnd) dates.push(monthEnd);
  return dates;
}

/** 돌봄코치 연간 조회 범위 — 전년 12/31 야간 근무의 1/1 이후 구간도 그해 한도에 들어간다. */
function careCoachAnnualRange(year) {
  return { start: `${year - 1}-12-31`, end: `${year}-12-31` };
}

/** 쿼리 1건의 읽기 — 돌려준 문서 수, 0건이어도 최소 1. */
function queryReads(matched) {
  return Math.max(1, matched);
}

/**
 * readScopedSchedules·readCoachShiftSlots 한 축의 읽기 — id를 `in` 청크로 나눠 청크마다 쿼리 1건.
 * id가 없으면(공석 근무자) 쿼리도 없다.
 */
function scopedQueryReads(countsPerId) {
  let reads = 0;
  for (let index = 0; index < countsPerId.length; index += IN_QUERY_CHUNK_SIZE) {
    const chunk = countsPerId.slice(index, index + IN_QUERY_CHUNK_SIZE);
    reads += queryReads(chunk.reduce((sum, count) => sum + count, 0));
  }
  return reads;
}

/** 근무자 축 — 같은 근무자의 근무 + 같은 사람(겸직)의 주거코치 근무. */
function workerSideReads({ schedules, coachShifts }) {
  return scopedQueryReads([schedules]) + scopedQueryReads([coachShifts]);
}

/** 대상자 축 — 같은 대상자의 근무. */
function clientSideReads(schedules) {
  return scopedQueryReads([schedules]);
}

/** 돌봄코치 저장이 더 읽는 양 — 그 대상자의 연간 돌봄코치 근무 전부. */
function careCoachSideReads(annualCount) {
  return CARE_COACH_EXTRA_FIXED_READS + queryReads(annualCount);
}

function percentile(values, ratio) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1);
  return sorted[index];
}

function distribution(values) {
  return {
    samples: values.length,
    p95: percentile(values, 0.95),
    max: values.length ? Math.max(...values) : 0,
  };
}

/** 그 달 근무가 가장 많은 id부터 `size`개 — 0건은 뺀다. 같으면 id 순(실행마다 같은 표본). */
function pickBusiest(monthCounts, size) {
  return Object.entries(monthCounts)
    .filter(([, count]) => count > 0)
    .sort(([idA, countA], [idB, countB]) => countB - countA || idA.localeCompare(idB))
    .slice(0, size)
    .map(([id]) => id);
}

/**
 * 측정 자체의 예상 읽기(count() 1회 = 1읽기 — 한 id·한 달 창은 인덱스 항목 1,000개를 넘지 않는다).
 * 디렉터리 2 + 월 건수(근무자·대상자) + 대상자별 연간 돌봄코치 + 표본 창(겸직 표본은 코치 창 추가).
 */
function estimateMeasurementReads({ workerCount, clientCount, dualRoleCount, sampleSize, sampleDateCount }) {
  const sampledWorkers = Math.min(sampleSize, workerCount);
  const sampledClients = Math.min(sampleSize, clientCount);
  return 2
    + workerCount + clientCount
    + clientCount
    + (sampledWorkers + sampledClients + Math.min(dualRoleCount, sampledWorkers)) * sampleDateCount;
}

/**
 * 표본에서 단건 저장 읽기를 추정하고 기준과 대조한다.
 * 두 축은 따로 표본을 뽑으므로 P95·최대를 축마다 구해 더한다(같은 사람·대상자가 아니어도 더하므로 보수적).
 *
 * @param {{
 *   year: number, month: number, sampleSize: number, sampleDates: string[],
 *   population: { workerMonthCounts: Record<string, number>, clientMonthCounts: Record<string, number> },
 *   workerWindows: Array<{ schedules: number, coachShifts: number }>,
 *   clientWindows: number[],
 *   careCoachAnnualCounts: number[],
 * }} input
 */
function buildScheduleApiLoadSummary(input) {
  const workerSide = input.workerWindows.map(workerSideReads);
  const clientSide = input.clientWindows.map(clientSideReads);
  // 표본이 비면(근무 0건) 저장은 빈 쿼리만 낸다 — 근무자 축 2(근무·코치), 대상자 축 1.
  const workerDist = workerSide.length ? distribution(workerSide) : { samples: 0, p95: 2, max: 2 };
  const clientDist = clientSide.length ? distribution(clientSide) : { samples: 0, p95: 1, max: 1 };
  const annual = input.careCoachAnnualCounts.filter((count) => count > 0);
  const annualDist = distribution(annual);

  const general = {
    p95: SINGLE_SAVE_FIXED_READS + workerDist.p95 + clientDist.p95,
    max: SINGLE_SAVE_FIXED_READS + workerDist.max + clientDist.max,
  };
  const careCoach = annual.length
    ? { p95: general.p95 + careCoachSideReads(annualDist.p95), max: general.max + careCoachSideReads(annualDist.max) }
    : null;
  const worstSingleSave = careCoach ? careCoach.max : general.max;

  return {
    year: input.year,
    month: input.month,
    model: {
      datePadding: SAVE_PATH_DATE_PADDING,
      inQueryChunkSize: IN_QUERY_CHUNK_SIZE,
      fixedReads: SINGLE_SAVE_FIXED_READS,
      careCoachExtraFixedReads: CARE_COACH_EXTRA_FIXED_READS,
      sampleSize: input.sampleSize,
      sampleDates: input.sampleDates,
    },
    thresholds: {
      singleSaveP95: SINGLE_SAVE_READ_P95_LIMIT,
      singleSaveMax: SINGLE_SAVE_READ_MAX_LIMIT,
    },
    population: {
      workers: distribution(Object.values(input.population.workerMonthCounts)),
      clients: distribution(Object.values(input.population.clientMonthCounts)),
    },
    windows: {
      workerSide: workerDist,
      clientSide: clientDist,
      careCoachAnnual: annualDist,
    },
    estimates: { general, careCoach, worstSingleSave },
    pass: {
      singleSaveP95: general.p95 <= SINGLE_SAVE_READ_P95_LIMIT,
      singleSaveMax: worstSingleSave <= SINGLE_SAVE_READ_MAX_LIMIT,
    },
  };
}

module.exports = {
  SAVE_PATH_DATE_PADDING,
  IN_QUERY_CHUNK_SIZE,
  CARE_COACH_SERVICE,
  SINGLE_SAVE_FIXED_READS,
  CARE_COACH_EXTRA_FIXED_READS,
  BUDGET_MODEL_READS_PER_SAVE,
  SINGLE_SAVE_READ_P95_LIMIT,
  SINGLE_SAVE_READ_MAX_LIMIT,
  DEFAULT_SAMPLE_SIZE,
  shiftDate,
  monthRange,
  saveWindow,
  saveScopeRange,
  sampleSaveDates,
  careCoachAnnualRange,
  queryReads,
  scopedQueryReads,
  workerSideReads,
  clientSideReads,
  careCoachSideReads,
  percentile,
  distribution,
  pickBusiest,
  estimateMeasurementReads,
  buildScheduleApiLoadSummary,
};
