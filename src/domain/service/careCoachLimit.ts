// src/domain/service/careCoachLimit.ts
// 돌봄코치 연간 한도의 기본값 — 대상자에 연간 풀(`돌봄코치AnnualLimit`)을 넣지 않았을 때 쓴다.
//
// 서버 저장 판정·근무 창·끌기·지난달 복사·패턴 적용·자동 배치가 모두 이 값을 본다. 예전에는
// 240이 리터럴로 여섯 곳에 흩어져 있어 한쪽만 바꾸면 사전 검사와 서버 판정이 갈라졌다(A2-024).
// 용어 설명(`constants/glossary`의 연간풀)도 같은 숫자를 말해야 한다 — 테스트가 맞춰 본다.

/** 돌봄코치 연간 한도 기본값(시간). */
export const DEFAULT_CARE_COACH_ANNUAL_LIMIT_HOURS = 240;
