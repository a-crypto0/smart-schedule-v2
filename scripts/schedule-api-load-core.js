// scripts/schedule-api-load-core.js
/* eslint-env node */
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
 *  - 그 밖의 고정 문서(인증·점검 플래그·레이트리밋·대상자·근무자·락·공휴일 색인) — SINGLE_SAVE_FIXED_READS.
 *
 * 표본은 **실제 근무 1건**(근무자·대상자·날짜)을 저장한다고 보고 두 축을 함께 센다. 두 축의 P95를 따로 구해
 * 더하면 실제로는 없는 저장이 된다 — 기관 서비스(주간활동·데이케어) 근무자는 여러 대상자를 동시에 맡아
 * 근무자 축이 두껍고(대상자 7~10명 × 5일 ≈ 35~50건), 24시간 대상자는 대상자 축이 두껍지만(≈15건)
 * 보통 한 저장에 함께 오지 않는다.
 *
 * ⚠️ 정본은 TS다. .js 운영 스크립트는 TS 모듈을 import할 수 없어 아래 상수를 **미러**한다.
 * tests/scripts/scheduleApiLoadModel.test.ts가 TS 상수를 import해 대조하므로 어긋나면 테스트가 깨진다.
 */

/** 저장 창의 앞뒤 여유 일수 ← src/domain/schedule/typeABonusAllocation.ts `TYPE_A_SIBLING_DATE_PADDING`. */
const SAVE_PATH_DATE_PADDING = 2;
/** `in` 쿼리 한 건에 넣는 id 수 ← src/domain/shared/inQueryChunk.ts `IN_QUERY_CHUNK_SIZE`. */
const IN_QUERY_CHUNK_SIZE = 10;
/** 공석 근무자 id ← src/domain/schedule/vacantWorker.ts `VACANT_WORKER_ID`. 저장 경로는 이 id로 근무자 축을 읽지 않는다. */
const VACANT_WORKER_ID = "vacant";
const CARE_COACH_SERVICE = "돌봄코치";

/**
 * 창 쿼리 밖의 고정 읽기(최악 경우) — 항목마다 저장 경로의 어디서 읽는지.
 * 새 근무 1건은 보통 8~11이다(기존 근무 없음 · 락 1 · 공휴일 색인 1 · 대상자-월 캐시 1, 캐시가 있으면 + 게이트 3).
 */
const SINGLE_SAVE_FIXED_READ_ITEMS = Object.freeze({
  /** requireScheduleEditor → requireActiveUser가 편집자 `users/{uid}`를 읽는다. */
  editorUser: 1,
  /** isMaintenanceRunning의 `systemOperations/data-reset` — 인스턴스 캐시가 10초뿐이라 Vercel에서는 거의 매번 읽는다. */
  maintenanceFlag: 1,
  /** consumeMutationRateLimit의 레이트리밋 버킷. */
  rateLimit: 1,
  /** 수정이면 기존 근무 문서. */
  existingSchedule: 1,
  /** readReferencedDocs의 대상자·근무자 문서. */
  client: 1,
  worker: 1,
  /** acquireMutationLocks의 날짜 락 — 자정을 넘기면 2. */
  dateLocks: 2,
  /** readHolidaySet의 holidayIndex/{YYYY} — 창이 해를 넘기면 2. */
  holidayIndex: 2,
  /**
   * 대상자-월 캐시 write-through(src/server/schedules/clientMonthWriteThrough.ts — 3-4 3-b ②)의 마지막 읽기 — 그 대상자·달의 캐시 문서 1,
   * 캐시가 있으면 게이트(전월·당월·익월) 3. 대신 저장자 달력의 재요청이 미스(그 대상자 한 달)에서 히트가 된다(readBudgetModel).
   */
  clientMonthCache: 1,
  clientMonthGates: 3,
});
const SINGLE_SAVE_FIXED_READS = Object.values(SINGLE_SAVE_FIXED_READ_ITEMS).reduce((sum, reads) => sum + reads, 0);
/** 돌봄코치만 더하는 고정 읽기 — 연간 락 2(해를 넘기는 야간) + 이듬해 연간 쿼리의 최소 1. */
const CARE_COACH_EXTRA_FIXED_READS = 3;

/**
 * 일반 저장(돌봄코치 연간 조회 제외) 1건의 P95 상한 — **서버 저장 경로의 회귀 천장**이다. 이 스크립트는 서버 쪽만 잰다.
 * measure:read-budget은 저장 1건의 서버 몫을 이 파일의 `singleSaveReads`(전형 창)에서 가져가고(실측은 `--save-server-reads`),
 * 그 값이 이 천장 안인지 tests/scripts/readBudgetModel.test.ts가 대조한다(drift). 브라우저 검증·저장자 달력 재요청·
 * 근무자 /api/schedules/mine 미스는 그쪽 `readBudgetModel.singleSaveCost`가 더한다.
 * 정상 데이터의 가장 두꺼운 저장은 기관 서비스 근무자다: 고정 14 + 근무자 축(대상자 10명 × 5일) 50
 * + 빈 코치 쿼리 1 + 대상자 축 5 ≈ 70. 창이 월 단위나 조직 전체로 넓어지는 회귀는 ≈200 이상이라 그 사이에 둔다.
 * 100은 일일 무료 한도 50,000의 0.2%다.
 */
const SINGLE_SAVE_READ_P95_LIMIT = 100;
/**
 * 단건 저장 1회의 최악(돌봄코치 연간 조회 포함) 상한 — 무료 한도 50,000/일의 1%.
 * 클릭 한 번이 하루 몫의 1%를 넘으면 실패한다. 가장 큰 항은 돌봄코치 연간 조회라 연말로 갈수록 커진다
 * (대상자당 월 15~30건 × 12). 넘으면 연간 사용량을 집계 문서로 접는 방향을 검토한다.
 */
const SINGLE_SAVE_READ_MAX_LIMIT = 500;
/** 축마다 고르는 표본 수(그 달 근무가 가장 많은 순). 표본마다 표본 구간 수만큼 저장 1건을 잰다. */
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

/**
 * 표본 구간 — 표본 날짜부터 창 길이만큼(말일을 넘지 않는다). 그 안의 첫 근무를 "저장할 근무"로 삼는다.
 * 구간들이 그 달을 빈틈없이 덮으므로 어느 주에 근무가 몰려 있어도 표본에 든다.
 */
function sampleSaveBlocks(year, month) {
  const { monthEnd } = monthRange(year, month);
  return sampleSaveDates(year, month).map((start) => {
    const end = shiftDate(start, SAVE_PATH_DATE_PADDING * 2);
    return { start, end: end < monthEnd ? end : monthEnd };
  });
}

function isVacantWorkerId(id) {
  return id === VACANT_WORKER_ID;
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

/**
 * 근무 1건 저장의 읽기(돌봄코치 연간 조회 제외) — 고정 + 그 근무자의 축 + 그 대상자의 축.
 * `worker`가 null이면 공석 근무자라 routes/schedules.ts가 근무자·코치 쿼리를 내지 않는다.
 */
function singleSaveReads({ worker, clientSchedules }) {
  return SINGLE_SAVE_FIXED_READS + (worker ? workerSideReads(worker) : 0) + clientSideReads(clientSchedules);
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
 * 측정 자체의 예상 읽기 **상한**(count() 1회 = 1읽기 — 한 id·한 달 창은 인덱스 항목 1,000개를 넘지 않는다).
 * 디렉터리 2 + 월 건수(근무자·대상자) + 대상자별 연간 돌봄코치
 * + 표본 구간마다 저장할 근무 찾기 1(limit 1) + 두 축 count() 2 + 짝 근무자가 겸직이면 코치 count() 1.
 * 근무자 표본은 겸직 수만큼, 대상자 표본은 짝 근무자를 미리 모르므로 겸직이 하나라도 있으면 전부를 코치 창에 센다.
 */
function estimateMeasurementReads({ workerCount, clientCount, dualRoleCount, sampleSize, sampleDateCount }) {
  const sampledWorkers = Math.min(sampleSize, workerCount);
  const sampledClients = Math.min(sampleSize, clientCount);
  const saves = (sampledWorkers + sampledClients) * sampleDateCount;
  const coachWindows = (Math.min(dualRoleCount, sampledWorkers) + (dualRoleCount > 0 ? sampledClients : 0)) * sampleDateCount;
  return 2
    + workerCount + clientCount
    + clientCount
    + saves * 3
    + coachWindows;
}

/**
 * 표본 저장들의 읽기를 기준과 대조한다.
 * P95는 **저장 1건씩**의 합에서 구한다(축별 P95를 더하지 않는다 — 머리말 참고). 축별 분포는 진단용으로만 낸다.
 * 최악 기준은 연간 조회가 가장 큰 대상자와 가장 두꺼운 표본 저장을 한 건으로 친 **상한**이다 —
 * 실제 저장 1건은 이보다 작거나 같으므로 보수적이다.
 *
 * @param {{
 *   year: number, month: number, sampleSize: number, sampleDates: string[],
 *   population: { workerMonthCounts: Record<string, number>, clientMonthCounts: Record<string, number> },
 *   saves: Array<{ worker: { schedules: number, coachShifts: number } | null, clientSchedules: number }>,
 *   careCoachAnnualCounts: number[],
 * }} input
 */
function buildScheduleApiLoadSummary(input) {
  const perSave = input.saves.map(singleSaveReads);
  const workerSide = input.saves.filter((save) => save.worker).map((save) => workerSideReads(save.worker));
  const clientSide = input.saves.map((save) => clientSideReads(save.clientSchedules));
  // 표본이 비면(근무 0건) 저장은 빈 쿼리만 낸다 — 근무자 축 2(근무·코치), 대상자 축 1.
  const emptySave = singleSaveReads({ worker: { schedules: 0, coachShifts: 0 }, clientSchedules: 0 });
  const general = perSave.length ? distribution(perSave) : { samples: 0, p95: emptySave, max: emptySave };
  const annual = input.careCoachAnnualCounts.filter((count) => count > 0);
  const annualDist = distribution(annual);

  const careCoachMax = annual.length ? general.max + careCoachSideReads(annualDist.max) : null;
  const worstSingleSave = careCoachMax ?? general.max;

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
      workerSide: distribution(workerSide),
      clientSide: distribution(clientSide),
      careCoachAnnual: annualDist,
    },
    estimates: { general, careCoachMax, worstSingleSave },
    pass: {
      singleSaveP95: general.p95 <= SINGLE_SAVE_READ_P95_LIMIT,
      singleSaveMax: worstSingleSave <= SINGLE_SAVE_READ_MAX_LIMIT,
    },
  };
}

module.exports = {
  SAVE_PATH_DATE_PADDING,
  IN_QUERY_CHUNK_SIZE,
  VACANT_WORKER_ID,
  CARE_COACH_SERVICE,
  SINGLE_SAVE_FIXED_READ_ITEMS,
  SINGLE_SAVE_FIXED_READS,
  CARE_COACH_EXTRA_FIXED_READS,
  SINGLE_SAVE_READ_P95_LIMIT,
  DEFAULT_SAMPLE_SIZE,
  saveWindow,
  saveScopeRange,
  sampleSaveDates,
  sampleSaveBlocks,
  isVacantWorkerId,
  careCoachAnnualRange,
  scopedQueryReads,
  singleSaveReads,
  pickBusiest,
  estimateMeasurementReads,
  buildScheduleApiLoadSummary,
};
