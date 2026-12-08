// src/domain/schedule/weeklyLimit.ts
// 주 근로시간 상한(52시간). 주는 월~일이고 경계는 `shared/dateHelpers`의 `weekKey`다.
//
// 주거코치 저장(서버)·연차 자동배치·근무표 자동 생성·AI 조정이 같은 값을 쓴다. 예전에는
// 52 * 60이 세 곳에 따로 있었다(A2-052). 활동지원 근무 저장 경로의 서버 가드는 아직 없다(CLAUDE.md 남은 과제 "주 52시간 서버측 하드 가드").

/** 주 52시간(실근로) 상한 — 분 단위. */
export const WEEKLY_WORK_LIMIT_MINUTES = 52 * 60;
