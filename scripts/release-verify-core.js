// scripts/release-verify-core.js
/* eslint-env node */
/*
 * release:verify 단계 목록 — 실행(release-verify.js)과 분리해 테스트가 단계를 검사할 수 있게 한다
 * (tests/scripts/releaseVerify.test.ts: 부르는 npm 스크립트가 package.json에 모두 있는지, `--yes`가 없는지).
 *
 * ⚠️ 레거시 마이그레이션 dry-run(roles·day-activity-extended·midnight-split)은 **게이트에 넣지 않는다**
 * (종합분석 A1-004·A1-005).
 *  - 예전 목록은 package.json에 없는 `migrate:type-a-bonus-cap`(2026-09 TS 전환 때 삭제)을 불러
 *    게이트가 늘 10번째 단계에서 멈췄다.
 *  - 남은 dry-run은 `--yes`로 읽기 가드(`confirmEstimatedReads`)를 건너뛰었다. midnight-split은
 *    활동지원·자부담 근무 전 기간(수만 건)과 공휴일 전체를 읽어 게이트 한 번이 일일 한도(50,000)의
 *    큰 몫을 조용히 썼다.
 *  - `--yes`만 빼면 가드가 예상치를 보여준 뒤 exit 1로 멈추므로 게이트가 다시 늘 실패한다.
 *  - 셋 다 이미 운영에 적용된 일회성 작업이고, 역할 백필이 남았는지는 아래 `check:roles`가 users만 읽어
 *    잡는다(roles 누락이면 실패). 마이그레이션은 배포에 필요할 때만 runbook 절차대로 따로 돌린다.
 *
 * 단계별 예상 읽기는 docs/deployment/firebase-vercel-release.md "Release verification gate" 표에 있다.
 */

/**
 * @param {{ target: "preview" | "production", year: string, month: string, npmBin: string, gitBin: string }} options
 * @returns {Array<[label: string, command: string, args: string[], artifactName?: string]>}
 */
function buildReleaseSteps({ target, year, month, npmBin, gitBin }) {
  return [
    ["lint", npmBin, ["run", "lint"]],
    ["unit tests", npmBin, ["test"]],
    ["production build", npmBin, ["run", "build"]],
    ["firestore rules tests", npmBin, ["run", "test:rules"]],
    ["high dependency audit", npmBin, ["audit", "--audit-level=high"]],
    ["diff whitespace check", gitBin, ["diff", "--check"]],
    ["strict Vercel/Firebase readiness", npmBin, ["run", "smoke:vercel-readiness:strict"]],
    // users 전체를 읽는다(사용자 수만큼 — 수백 건).
    ["roles data quality", npmBin, ["run", "check:roles"], "roles-data-quality.txt"],
    // count() 집계만 — 활성 인력·대상자 수 + 표본 창 수(기본 수백 건). JSON_SUMMARY를 산출물로 남긴다.
    ["schedule API load measurement", npmBin, ["run", "measure:schedule-api", "--", `--year=${year}`, `--month=${month}`], "schedule-api-measurement.txt"],
    [`remote role smoke (${target})`, npmBin, ["run", `smoke:remote:${target}`]],
    [`remote E2E (${target})`, npmBin, ["run", "test:e2e:remote"]],
    [`remote accessibility (${target})`, npmBin, ["run", "test:a11y"]],
  ];
}

module.exports = { buildReleaseSteps };
