// src/domain/admin/dataReset.ts
import { COLLECTIONS } from "@/constants";
import { HOLIDAY_INDEX_COLLECTION } from "@/domain/shared/holidayIndex";
import { DIRECTORIES_COLLECTION } from "@/domain/access/workerDirectory";
import type { ISOTimestamp } from "@/types";

/** 초기화 실행 전 사용자가 정확히 입력해야 하는 확인 문구. 서버도 동일 값을 검증한다. */
export const DATA_RESET_CONFIRM_TEXT = "초기화";
export const DATA_RESET_OPERATION_COLLECTION = "systemOperations";
export const DATA_RESET_OPERATION_ID = "data-reset";
export const DATA_RESET_STALE_AFTER_MS = 10 * 60 * 1000;

/**
 * `systemOperations/data-reset` 문서 — 쓰는 쪽은 `src/server/routes/admin/data-reset.ts`. 시작(이어서 포함)할 때 통째로 쓰고,
 * 지우는 동안 진행 위치·`updatedAt`을, 끝나면 `completed`, 실패하면 `failed`를 merge한다.
 */
export interface DataResetOperation {
  operationId: string;
  /** `running`이고 `updatedAt`이 `DATA_RESET_STALE_AFTER_MS` 안이면 점검 중(인증 API 503 — `isDataResetLockActive`). */
  status: "running" | "completed" | "failed";
  ownerUid: string;
  /** 다음에 지울 컬렉션의 `RESET_COLLECTIONS` 순번 — 이어서 지울 시작점. */
  currentCollectionIndex: number;
  /** 지우던 컬렉션. 끝나면 지우고, 실패 기록은 모르면 null을 쓴다. */
  currentCollection?: string | null;
  /** 컬렉션 → 지운 문서 수(이어서 한 몫 포함). */
  deletedCounts: Record<string, number>;
  startedAt: ISOTimestamp;
  resumedAt?: ISOTimestamp;
  updatedAt: ISOTimestamp;
  completedAt?: ISOTimestamp;
  failedAt?: ISOTimestamp;
  /** 오류 코드만(`data-reset-failed`) — 상세는 서버 로그. 끝나면 지운다. */
  lastError?: string;
}

export function isDataResetLockActive(
  state: { status?: unknown; updatedAt?: unknown } | undefined,
  nowMs = Date.now(),
): boolean {
  if (state?.status !== "running" || typeof state.updatedAt !== "string") return false;
  const updatedAtMs = Date.parse(state.updatedAt);
  return Number.isFinite(updatedAtMs) && nowMs - updatedAtMs < DATA_RESET_STALE_AFTER_MS;
}

// ⚠️ `directories`(파생 요약)를 **반드시 지워야 한다.** 예전에는 "users에서 파생되는데
// users는 보존이라 지우면 읽기만 는다"는 이유로 빠져 있었는데, 그 논리는
// `directories/workers`에만 맞다 — 같은 컬렉션의 `directories/clients`는 **삭제 대상인
// clients에서 파생**되고 센터 전 대상자의 이름·팀을 담고 있다.
//
// 남겨두면 `complete: true` 표시까지 함께 남는다. 자가 치유는 그 표시가 **없을 때만**
// 발동하므로(`clients/search.ts`) 재생성이 영원히 일어나지 않고, 주거코치 검색에 초기화 전
// 명단이 계속 나온다. 증분 갱신이 merge라 새 대상자가 옛 문서에 덧씌워져 유령 항목이
// 늙지도 않는다.
//
// 지워도 안전하다: 전체 재작성만 `complete`를 찍고(`rebuildDerivedDocs`), 읽는 쪽은
// 표시가 없으면 원본으로 폴백한다. 초기화 직후 첫 조회가 빈 원본에서 재생성해
// 올바른 빈 결과를 만든다(읽기 몇 건이 전부다).
export const RESET_COLLECTIONS = [
  COLLECTIONS.SCHEDULES,
  COLLECTIONS.SCHEDULE_VERSIONS,
  COLLECTIONS.TODOS,
  COLLECTIONS.HOUSE_COACH_SHIFTS,
  COLLECTIONS.CLIENTS,
  COLLECTIONS.PATTERNS,
  COLLECTIONS.HOLIDAYS,
  HOLIDAY_INDEX_COLLECTION,
  COLLECTIONS.UNIT_PRICES,
  COLLECTIONS.STAFF_ATTENDANCE,
  "scheduleMutationLocks",
  "scheduleMutationRateLimits",
  "reportCaches",
  "reportSources",
  DIRECTORIES_COLLECTION,
  // 근무 스냅샷(대상자명·인력명·시각)이 문서 안에 통째로 들어 있어, 남기면 "데이터가 없는"
  // 센터에서 옛 대상자 정보가 그대로 보인다. 참조하는 근무는 이미 지워져 깨진 상태다.
  COLLECTIONS.SCHEDULE_SCENARIOS,
  // 인력 계정은 보존되므로 참조가 깨지진 않지만, 옛 근무 불가가 새 근무표 작성을 조용히
  // 막는다. 같은 성격의 운영 데이터인 staffAttendance는 이미 위에 있다.
  COLLECTIONS.WORKER_AVAILABILITY,
] as const;

/** 초기화로 삭제되는 컬렉션의 사용자 표시 라벨. UI 목록은 이 맵에서 파생해 실제 삭제 대상과 어긋나지 않게 한다. */
export const RESET_COLLECTION_LABELS: Record<(typeof RESET_COLLECTIONS)[number], string> = {
  [COLLECTIONS.SCHEDULES]: "모든 근무 일정",
  [COLLECTIONS.SCHEDULE_VERSIONS]: "달력 갱신 신호",
  [COLLECTIONS.TODOS]: "모든 일정(Todo)",
  [COLLECTIONS.HOUSE_COACH_SHIFTS]: "모든 주거코치 근무",
  [COLLECTIONS.CLIENTS]: "모든 대상자 정보",
  [COLLECTIONS.PATTERNS]: "모든 반복 패턴",
  [COLLECTIONS.HOLIDAYS]: "공휴일 데이터",
  [HOLIDAY_INDEX_COLLECTION]: "공휴일 연 단위 색인",
  [COLLECTIONS.UNIT_PRICES]: "장기요양 단가표",
  [COLLECTIONS.STAFF_ATTENDANCE]: "직원 근태 기록",
  scheduleMutationLocks: "근무 저장 잠금",
  scheduleMutationRateLimits: "근무 저장 횟수 제한 기록",
  reportCaches: "급여·자부담·사용량 집계 캐시",
  reportSources: "집계 캐시 버전 정보",
  [DIRECTORIES_COLLECTION]: "대상자·인력 검색 요약",
  [COLLECTIONS.SCHEDULE_SCENARIOS]: "what-if 시나리오",
  [COLLECTIONS.WORKER_AVAILABILITY]: "지원인력 근무 불가·상시 가용성",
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

/**
 * 데이터 관리 화면이 보이는 초기화 상태(설계 D4-03 — 실행 목록 E19).
 * `stalled`는 `running`이지만 `DATA_RESET_STALE_AFTER_MS` 넘게 갱신이 없는 것 — 서버가 점검으로 보지 않고(앱은 다시 열린다)
 * 같은 POST가 이어서 지운다. `failed`도 같은 POST로 이어 간다.
 */
export type DataResetPhase = "none" | "running" | "stalled" | "failed" | "completed";

export interface DataResetStatusView {
  phase: DataResetPhase;
  /** 지우던(또는 멈춘) 컬렉션의 화면 이름. 모르면 undefined. */
  collectionLabel?: string;
  /** 다 지운 컬렉션 수 / 전체. */
  doneCollections: number;
  totalCollections: number;
  /** 지금까지 지운 문서 수(이어서 한 몫 포함). */
  deletedTotal: number;
  /** 단계의 기준 시각(ISO) — 완료는 completedAt, 실패는 failedAt, 그 밖은 updatedAt. */
  at?: string;
}

function isResetCollection(value: unknown): value is (typeof RESET_COLLECTIONS)[number] {
  return typeof value === "string" && (RESET_COLLECTIONS as readonly string[]).includes(value);
}

/** `GET /api/admin/data-reset`의 `state`(문서 그대로, 없으면 null)를 화면 상태로. 모르는 모양은 `none`. */
export function describeDataResetState(state: unknown, nowMs = Date.now()): DataResetStatusView {
  const totalCollections = RESET_COLLECTIONS.length;
  const record = state && typeof state === "object" ? state as Record<string, unknown> : undefined;
  const status = record?.status;
  if (!record || (status !== "running" && status !== "failed" && status !== "completed")) {
    return { phase: "none", doneCollections: 0, totalCollections, deletedTotal: 0 };
  }

  const phase: DataResetPhase = status === "running"
    ? (isDataResetLockActive(record, nowMs) ? "running" : "stalled")
    : status;
  const index = record.currentCollectionIndex;
  const doneCollections = Number.isInteger(index) ? Math.min(Math.max(0, index as number), totalCollections) : 0;
  const current = isResetCollection(record.currentCollection)
    ? record.currentCollection
    : (phase !== "completed" && doneCollections < totalCollections ? RESET_COLLECTIONS[doneCollections] : undefined);
  const counts = record.deletedCounts && typeof record.deletedCounts === "object"
    ? Object.values(record.deletedCounts as Record<string, unknown>)
    : [];
  const deletedTotal = counts.reduce<number>((sum, value) => sum + (typeof value === "number" && Number.isFinite(value) ? value : 0), 0);
  const atField = phase === "completed" ? record.completedAt : phase === "failed" ? record.failedAt : record.updatedAt;
  const at = typeof atField === "string" ? atField : typeof record.updatedAt === "string" ? record.updatedAt : undefined;

  return {
    phase,
    ...(phase !== "completed" && current && { collectionLabel: RESET_COLLECTION_LABELS[current] }),
    doneCollections: phase === "completed" ? totalCollections : doneCollections,
    totalCollections,
    deletedTotal,
    ...(at && { at }),
  };
}
