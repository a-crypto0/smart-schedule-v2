import { NextResponse } from "next/server";
import { apiErrorStatus } from "@/domain/shared/apiErrorStatus";

export const DEFAULT_API_ERROR = "Internal server error";

export function getApiErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : DEFAULT_API_ERROR;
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
  return apiError(message, resolveStatus(message));
}
