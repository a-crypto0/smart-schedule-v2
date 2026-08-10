import { COLLECTIONS } from "@/constants";

/** 초기화 실행 전 사용자가 정확히 입력해야 하는 확인 문구. 서버도 동일 값을 검증한다. */
export const DATA_RESET_CONFIRM_TEXT = "초기화";
export const DATA_RESET_OPERATION_COLLECTION = "systemOperations";
export const DATA_RESET_OPERATION_ID = "data-reset";
export const DATA_RESET_STALE_AFTER_MS = 10 * 60 * 1000;

export function isDataResetLockActive(
  state: { status?: unknown; updatedAt?: unknown } | undefined,
  nowMs = Date.now(),
): boolean {
  if (state?.status !== "running" || typeof state.updatedAt !== "string") return false;
  const updatedAtMs = Date.parse(state.updatedAt);
  return Number.isFinite(updatedAtMs) && nowMs - updatedAtMs < DATA_RESET_STALE_AFTER_MS;
}

export const RESET_COLLECTIONS = [
  COLLECTIONS.SCHEDULES,
  COLLECTIONS.TODOS,
  COLLECTIONS.HOUSE_COACH_SHIFTS,
  COLLECTIONS.CLIENTS,
  COLLECTIONS.PATTERNS,
  COLLECTIONS.HOLIDAYS,
  COLLECTIONS.UNIT_PRICES,
  COLLECTIONS.STAFF_ATTENDANCE,
  "scheduleMutationLocks",
  "scheduleMutationRateLimits",
  "reportCaches",
  "reportSources",
] as const;

/** 초기화로 삭제되는 컬렉션의 사용자 표시 라벨. UI 목록은 이 맵에서 파생해 실제 삭제 대상과 어긋나지 않게 한다. */
export const RESET_COLLECTION_LABELS: Record<(typeof RESET_COLLECTIONS)[number], string> = {
  [COLLECTIONS.SCHEDULES]: "모든 근무 일정",
  [COLLECTIONS.TODOS]: "모든 일정(Todo)",
  [COLLECTIONS.HOUSE_COACH_SHIFTS]: "모든 주거코치 근무",
  [COLLECTIONS.CLIENTS]: "모든 대상자 정보",
  [COLLECTIONS.PATTERNS]: "모든 반복 패턴",
  [COLLECTIONS.HOLIDAYS]: "공휴일 데이터",
  [COLLECTIONS.UNIT_PRICES]: "장기요양 단가표",
  [COLLECTIONS.STAFF_ATTENDANCE]: "직원 근태 기록",
  scheduleMutationLocks: "근무 저장 잠금",
  scheduleMutationRateLimits: "근무 저장 횟수 제한 기록",
  reportCaches: "급여·자부담·사용량 집계 캐시",
  reportSources: "집계 캐시 버전 정보",
};

// Firestore 배치 상한은 500 writes다. 호출부가 청크마다 진행상황 카운터 update를
// 1건 더 넣으므로 삭제는 499까지만 담는다(500이면 커밋이 항상 실패했다).
export const MAX_DATA_RESET_DELETES_PER_BATCH = 499;

export function chunkDocumentIds(ids: string[], size = MAX_DATA_RESET_DELETES_PER_BATCH): string[][] {
  const chunks: string[][] = [];
  for (let index = 0; index < ids.length; index += size) {
    chunks.push(ids.slice(index, index + size));
  }
  return chunks;
}
