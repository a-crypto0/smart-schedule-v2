// scripts/check-legacy-data.ts
/*
 * 레거시 폴백 점검 — 옛 문서를 위한 폴백을 지워도 되는지 운영 데이터로 센다(종합분석 B2 묶음 3 · 3-7).
 * 점검 목록·조회·'0건이면 무엇을 지우나'는 scripts/lib/legacyDataCheck.ts, 절차는 docs/development/operations-scenarios.md 시나리오 7.
 *
 * 쓰기는 없다. 기본은 count() 집계만(컬렉션 전체 수 5건 + 점검 8건 — 1,000건당 1읽기)이고 시작 전에 예상 읽기를 보인다.
 * 문서를 받는 `--detail`(대상자·시나리오·주거코치 근무 전체, 표 밖 서비스 근무 최대 500건, 상시 가용성 문서 1건)은 `--yes`가 있어야 진행한다.
 * 붙기 전에 대상(실제 프로젝트·에뮬레이터)을 출력하고, 설정 프로젝트와 서비스 계정 키가 다르면 멈춘다(scripts/lib/firebaseTarget.js).
 * 한도의 하루는 태평양 자정(한국 16:00, 서머타임 해제 기간 17:00)에 바뀐다 — 그 직후에 돌린다.
 *
 * 사용:
 *   npm run check:legacy                      # count()만
 *   npm run check:legacy -- --detail --yes    # 이월 기준 연도·시나리오 지문·주거코치 근무 휴게·표 밖 서비스 이름·상시 가용성 {}까지(문서를 받는다)
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npm run check:legacy   # 에뮬레이터
 */
import { getMigrationDb } from "./lib/firebaseAdmin";
import firebaseTarget from "./lib/firebaseTarget.js";
import { runLegacyDataCheck } from "./lib/legacyDataCheck";

// 자격증명 오류(getMigrationDb)도 같은 출구로 — 스택 대신 한 줄로 알린다.
Promise.resolve()
  .then(() => runLegacyDataCheck(getMigrationDb(), process.argv, {
    targetLabel: firebaseTarget.describeFirebaseTarget(process.env).label,
  }))
  .then(
    ({ exitCode }) => process.exit(exitCode),
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exit(1);
    },
  );
