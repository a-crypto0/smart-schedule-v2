// scripts/measure-read-budget.ts
/*
 * Firestore 일일 예산 진단 — 무료 한도(읽기 50,000 · 쓰기 20,000 · 삭제 20,000/일)를 **일일 총합**으로 모델링한다.
 * 평균일(경보 70% · 실패 100%)과 동작 1회 S2·S3(하루 읽기의 10%)를 게이트하고, 월초 피크일과 S1(현황 이월 재계산
 * 1요청 — A3-004가 받아들인 요청당 상한)은 NOTE로 함께 출력한다.
 * 모델과 상수 출처는 scripts/lib/readBudgetModel.ts, 측정 절차와 읽기 가드는 scripts/lib/readBudgetMeasure.ts.
 *
 * 측정 자체도 읽기다: 1단계 count() ≈15건 + 디렉터리 2건, 2단계 count() ≈(대상자 + 지원인력 + 13개월)건.
 * 시작 전에 예상치를 보여주고, 문서를 받는 `--detail`이나 상한(2,500)을 넘으면 `--yes`가 있어야 진행한다.
 * 한도의 하루는 태평양 자정(한국 16:00, 서머타임 해제 기간 17:00)에 바뀐다 — 그 직후에 1회만 돌린다.
 *
 * 사용:
 *   npm run measure:read-budget -- --year=2026 --month=11
 *   npm run measure:read-budget -- --admins=5 --staff=20 --workers=150 --sessions=2
 *   npm run measure:read-budget -- --save-server-reads=<measure:schedule-api의 general.p95>
 *   npm run measure:read-budget -- --detail --yes   # 사회복지사·지원인력 담당 분포를 대상자 문서로 잰다
 * 가정 인자(saves-per-day·bulk-per-day·peak-group 등)는 출력의 "가정" 절에 전부 나온다.
 */
import { getMigrationDb } from "./lib/firebaseAdmin";
import { runReadBudgetMeasurement } from "./lib/readBudgetMeasure";

// 자격증명 오류(getMigrationDb)도 같은 출구로 — 스택 대신 한 줄로 알린다.
Promise.resolve().then(() => runReadBudgetMeasurement(getMigrationDb(), process.argv)).then(
  ({ exitCode }) => process.exit(exitCode),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
