// src/server/http/scheduleMutationErrorStatus.ts
// /api/schedules 오류 코드 → HTTP 상태. **공용 매핑(`domain/shared/apiErrorStatus.ts`)을 따르고** 이 경로만의 계약만 덮어쓴다.
//
// 이 경로만의 계약(화면 `scheduleErrorMessage`·재시도 판단이 기대는 것 — 바꾸면 화면도 함께 본다):
// - `*-not-found` → 400(공용 404) — 저장·삭제 대상이 사라졌다는 것은 요청이 낡았다는 뜻이다.
// - 한도 초과 `*-exceeded`(일일·연간·2인 정원·쓰기 상한) → 409(공용 500). 레이트리밋은 공용대로 429.
// - `inactive-client` → 409.
// 락 경합 `schedule-busy`(409)는 주거코치 근무 라우트도 내므로 공용 매핑에 있다.
// 예전에는 전용 매핑이 처음부터 따로 있어 `maintenance-mode`·`request-too-large`가 공용(503·413)과 달리 500으로 나갔다(A3-024).
// 서버만 쓰는 매핑이라 `domain/schedule/scheduleMutation.ts`에서 옮겼다(B1-004).
import { apiErrorStatus } from "@/domain/shared/apiErrorStatus";

export function getScheduleMutationErrorStatus(message: string): number {
  if (message.endsWith("-not-found")) return 400;
  if (message === "inactive-client") return 409;
  if (message.endsWith("-exceeded") && apiErrorStatus(message) !== 429) return 409;
  return apiErrorStatus(message);
}

/** gRPC `ABORTED` — Firestore 트랜잭션이 경합으로 커밋하지 못했다. */
const GRPC_ABORTED = 10;

/**
 * 락 경합이 SDK 재시도(기본 5회)를 넘기면 `10 ABORTED: Too much contention…` 원문이 던져진다. 코드가 아니라
 * 응답에서는 `Internal server error`(500)가 되고 화면은 서버 오류로 보였다 — 같은 날짜를 여럿이 동시에 저장한
 * 것뿐이므로 다시 시도하라는 `schedule-busy`로 바꾼다(A3-024). 다른 오류는 그대로 돌려준다.
 * 같은 date-* 락을 잡는 주거코치 근무 라우트(/api/house-coach-shifts)도 이 함수를 쓴다(사용자 결정 2026-11-18) —
 * 화면은 자동으로 다시 보내지 않고 "잠시 후 다시 시도해 주세요"를 보인다(`scheduleErrorMessage`).
 */
export function normalizeScheduleMutationError(error: unknown): unknown {
  if (error instanceof Error && (error as { code?: unknown }).code === GRPC_ABORTED) return new Error("schedule-busy");
  return error;
}
