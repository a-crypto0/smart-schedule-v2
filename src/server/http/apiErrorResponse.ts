// src/server/http/apiErrorResponse.ts
// Route Handler의 예외 → 표준 JSON 오류 응답(`{ error: <코드> }`).
//
// ⚠️ **응답에는 오류 코드만 싣는다.** 화면은 짧은 kebab-case 코드(`admin-required`·`schedule-overlap`…)로
// 문구와 상태를 고른다(`domain/shared/apiErrorStatus.ts`·`scheduleErrorMessage.ts`). 그 밖의 메시지 —
// Firebase SDK·Node 원문(문서 경로·인덱스 콘솔 URL·프로젝트 id·`Cannot destructure …`) — 는 무인증
// `/api/signup`에도 그대로 실렸다(B5-017). 그런 메시지는 일반 문구로 바꾸고 상세는 서버 로그에만 남긴다.
import { NextResponse } from "next/server";
import { apiErrorStatus } from "@/domain/shared/apiErrorStatus";

export const DEFAULT_API_ERROR = "Internal server error";

/** 화면이 알아보는 오류 코드 모양 — 소문자로 시작하는 kebab-case(`invalid-json`, `ai-provider-timeout`). */
const API_ERROR_CODE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

export function isApiErrorCode(message: string): boolean {
  return API_ERROR_CODE.test(message);
}

/** 응답에 실어도 되는 메시지. 코드가 아니면 일반 문구다. */
export function getApiErrorMessage(error: unknown): string {
  return error instanceof Error && isApiErrorCode(error.message) ? error.message : DEFAULT_API_ERROR;
}

export function apiError(message: string, status = apiErrorStatus(message), details?: Record<string, unknown>) {
  return NextResponse.json({ error: message, ...details }, { status });
}

/** Route Handler의 예외를 프로젝트 표준 JSON 오류 계약으로 변환한다. */
export function apiErrorResponse(
  error: unknown,
  resolveStatus: (message: string) => number = apiErrorStatus,
) {
  const message = getApiErrorMessage(error);
  // 코드가 아닌 예외는 예상하지 못한 것이다 — 응답에서 지운 상세를 운영자가 볼 수 있게 남긴다.
  if (message === DEFAULT_API_ERROR) console.error("API 처리 중 예상하지 못한 오류:", error);
  return apiError(message, resolveStatus(message));
}
