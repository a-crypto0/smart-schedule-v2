// src/domain/shared/inputLimits.ts
// 입력 상한 — 메모·이름·비밀번호 길이, 연·월로 고르는 기간의 연도 범위. 서버 검증과 화면 검증이 같은 값을 본다.

export const MAX_NOTE_LENGTH = 500;
export const MAX_NAME_LENGTH = 100;

/** 비밀번호 길이(6~128자) — 가입·계정 생성·본인 변경이 같은 규칙을 쓰고(`domain/access/signup.ts`), 오류 문구도 이 값을 쓴다. */
export const PASSWORD_MIN_LENGTH = 6;
export const PASSWORD_MAX_LENGTH = 128;

/**
 * 연·월로 고르는 기간(월 조회·단가·월 시급·이월 기준 연도·시나리오·AI 해석)의 연도 범위.
 * 예전에는 2020~2100이 리터럴로 열세 곳에 있었고 시나리오 저장만 2000~2100이었다(B2-005).
 */
export const PERIOD_YEAR_MIN = 2020;
export const PERIOD_YEAR_MAX = 2100;

/** 기간 연도인가 — 정수이고 `PERIOD_YEAR_MIN`~`PERIOD_YEAR_MAX`. */
export function isValidPeriodYear(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= PERIOD_YEAR_MIN && (value as number) <= PERIOD_YEAR_MAX;
}

export function isValidFreeText(value: unknown, maxLength = MAX_NOTE_LENGTH): value is string {
  return typeof value === "string" && value.length <= maxLength;
}
