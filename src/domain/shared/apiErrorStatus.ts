// src/domain/shared/apiErrorStatus.ts
// API 라우트 공용 오류 코드 → HTTP 상태. 정본은 오류 코드표(`domain/shared/apiErrorCodes.ts`)이고 여기는 읽기만 한다.
// /api/schedules는 이 상태를 따르되 자기 계약(`*-not-found` → 400)만 덮어쓴다 — `server/http/scheduleMutationErrorStatus.ts`.
import { API_ERROR_CODES, isApiErrorCode } from "@/domain/shared/apiErrorCodes";

/** 표의 코드면 그 상태, 아니면(코드가 아닌 예외 — 응답은 `Internal server error`) 500. */
export function apiErrorStatus(message: string): number {
  return isApiErrorCode(message) ? API_ERROR_CODES[message].status : 500;
}
