/* eslint-env node */
// scripts/measurement-guard.js
/*
 * measure:* 스크립트의 읽기 가드 — 측정이 먼저 **자기 읽기를 추정해 보여주고**, 큰 읽기 앞에서는 `--yes`를 요구한다
 * (종합분석 A7-014 — `measure:read-budget`이 가드 없이 돌봄코치 13개월·월 근무·활성 대상자 문서를 받아 1회 ≈7,000~9,000건을 썼다).
 *
 * 규칙은 마이그레이션의 `confirmEstimatedReads`(scripts/lib/migrationRunner.ts)와 같은 모양이다.
 *  - count() 집계와 작은 고정 문서(디렉터리 요약 등)만 읽는 측정은 합계가 상한(`MEASUREMENT_READ_CEILING`) 이하이면 바로 돈다.
 *    release:verify가 `--yes` 없이 `measure:schedule-api`를 부르므로(releaseVerify.test.ts가 `--yes`를 금지) 평소 규모는 통과해야 한다.
 *  - 문서를 실제로 받는 단계(`documents: true`)가 하나라도 있거나 합계가 상한을 넘으면 `--yes`가 있어야 한다.
 * 한도의 하루는 태평양 자정에 바뀐다(한국 16:00, 서머타임 해제 기간 17:00) — 측정은 그 직후에 돌린다.
 */

/** 확인 없이 쓸 수 있는 측정 1회의 읽기 — 무료 한도(50,000/일)의 5%. */
const MEASUREMENT_READ_CEILING = 2500;
const FREE_TIER_DAILY_READS = 50000;

/** count() 1건의 읽기 — 집계는 1,000건당 1읽기(0건이어도 1). */
function countQueryReads(matched) {
  return Math.max(1, Math.ceil(matched / 1000));
}

/**
 * @param {{ steps: Array<{ label: string, reads: number, documents?: boolean }>, argv?: string[], ceiling?: number }} input
 * @returns {{ total: number, ceiling: number, needsConfirmation: boolean, confirmed: boolean, proceed: boolean, reasons: string[] }}
 */
function evaluateMeasurementReads({ steps, argv = process.argv, ceiling = MEASUREMENT_READ_CEILING }) {
  const total = steps.reduce((sum, step) => sum + Math.max(0, Math.round(step.reads)), 0);
  const reasons = [];
  const documentSteps = steps.filter((step) => step.documents);
  if (documentSteps.length > 0) {
    reasons.push(`문서를 실제로 받는 단계가 있습니다(${documentSteps.map((step) => step.label).join(", ")}).`);
  }
  if (total > ceiling) reasons.push(`예상 읽기 ${total}이 확인 없이 쓸 수 있는 상한 ${ceiling}을 넘습니다.`);
  const needsConfirmation = reasons.length > 0;
  const confirmed = argv.includes("--yes");
  return { total, ceiling, needsConfirmation, confirmed, proceed: !needsConfirmation || confirmed, reasons };
}

/** 측정 전에 보여줄 줄 — 단계별 예상과 합계, 한도 대비 비율. */
function formatMeasurementPlan(steps, result) {
  const lines = ["이 측정의 예상 읽기(시작 전):"];
  for (const step of steps) {
    lines.push(`  ${step.label}: ${Math.round(step.reads)}${step.documents ? " (문서 수신)" : ""}`);
  }
  lines.push(`  합계: ${result.total} / 무료 한도 ${FREE_TIER_DAILY_READS}/일 (${Math.round((result.total / FREE_TIER_DAILY_READS) * 100)}%)`);
  return lines;
}

/** 확인이 필요한데 `--yes`가 없을 때의 오류 — 호출부가 던져 아무것도 더 읽지 않고 멈춘다. */
function measurementConfirmationError(result) {
  return new Error(`${result.reasons.join(" ")} 위 수치를 확인한 뒤 --yes를 붙여 다시 실행하세요.`);
}

module.exports = {
  MEASUREMENT_READ_CEILING,
  FREE_TIER_DAILY_READS,
  countQueryReads,
  evaluateMeasurementReads,
  formatMeasurementPlan,
  measurementConfirmationError,
};
