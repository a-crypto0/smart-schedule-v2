// src/utils/reportError.ts
// 급여/자부담 리포트 API 오류 코드를 사용자에게 보여줄 한국어 안내로 변환한다 — 문구는 오류 코드표(`domain/shared/apiErrorCodes.ts`).
// 서버(`apiErrorResponse` — 상태는 `apiErrorStatus`)는 짧은 코드("admin-required" 등)만 싣고,
// 코드가 아닌 예외는 "Internal server error"로 바꾼다.
import { apiErrorText } from "@/domain/shared/apiErrorCodes";

export function reportErrorMessage(raw: string | undefined | null): string {
  return apiErrorText(raw ?? "", "리포트를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
}
