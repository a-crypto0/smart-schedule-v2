// src/domain/access/workerDirectory.ts
// 인력 디렉터리 **요약 문서**(`directories/workers`)의 순수 헬퍼 — 서버(쓰기)와 클라이언트(읽기)가 공유한다.
// 전 센터가 똑같이 읽는 활성 지원인력·주거코치 목록을 users 낱개 대신 문서 1건으로 접은 파생본이다.
//
// 요약에는 화면이 실제로 쓰는 필드만 담는다(이름·역할·소속·메모) — 사회복지사가 무관한 인력의
// `loginId`·`email`을 받지 않는다.
//
// 원본 `users`가 정본이고, 이 문서는 users 쓰기와 **같은 batch**에서 갱신된다. 없거나 읽기가 실패하면
// 관리자 화면만 원본 쿼리로 폴백하고(rules가 users 목록을 admin에게만 연다 — B5-003), 다른 역할은
// 재생성(`/api/directories/rebuild`)을 기다린다. 조각·`complete` 표시는 `src/server/directory/rebuildDerivedDocs.ts` 머리 주석.
import type { ISOTimestamp, UserRole, Worker } from "@/types";
import { getUserRoles, hasAnyRole } from "@/domain/access/roles";

export const DIRECTORIES_COLLECTION = "directories";
export const WORKER_DIRECTORY_DOC_ID = "workers";

/**
 * 이 요약을 그대로 써도 되는가 — 원본 users 전체에서 만들어진 것인지.
 *
 * ⚠️ 서버의 증분 갱신은 `merge: true`라 문서가 없으면 **만든다**. 백필 전에 관리자가 계정을
 * 한 건만 수정해도 **그 한 명만 담긴** 요약이 생기는데, 그걸 전체로 오해하면 근무 모달의
 * 지원인력 목록이 비어 배정 자체가 막힌다. 표시가 없으면 채택하지 않고 재생성을 요청한다
 * (관리자 화면은 그동안 users 구독으로 폴백한다).
 */
export function isCompleteWorkerDirectory(data: Record<string, unknown> | undefined): boolean {
  return data?.complete === true;
}

/** 요약 문서의 항목. `users` 문서에서 화면이 쓰는 필드만 남긴다. */
interface WorkerDirectoryEntry {
  name: string;
  roles: UserRole[];
  organizations?: string[];
  memo?: string;
  createdAt?: ISOTimestamp;
}

/**
 * 항목에서 **빠질 수 있는** 필드 — 증분 갱신이 `FieldValue.delete()`로 지울 키 목록이다.
 * ⚠️ merge는 맵을 깊게 병합해 키를 빼도 옛 값이 남는다(정본: `src/server/directory/entryMerge.ts`).
 * 선택 필드를 추가하면 여기에도 넣어야 한다.
 */
/**
 * `directories/workers` 문서. 재생성(`src/server/directory/rebuildDerivedDocs.ts`)이 통째로 쓰며 `complete`를 찍고,
 * 계정 쓰기는 `entries.{uid}`와 `updatedAt`만 merge한다(`src/server/directory/workerDirectory.ts`).
 */
export interface WorkerDirectoryDoc {
  entries: Record<string, WorkerDirectoryEntry>;
  /** 원본 전체로 만들었다 — 없으면 조각이다(`isCompleteWorkerDirectory`). */
  complete?: true;
  updatedAt: ISOTimestamp;
}

export const WORKER_DIRECTORY_OPTIONAL_FIELDS: readonly (keyof WorkerDirectoryEntry)[] = [
  "organizations",
  "memo",
  "createdAt",
];

/**
 * 호출부는 Firestore 문서를 그대로 넘긴다(`{ ...snap.data(), ...update }`) — 필드 타입이
 * 보장되지 않으므로 전부 unknown으로 받고 여기서 판정한다. 역할 해석은
 * `getUserRoles`가 유효한 값만 남기므로 그 필터를 단일 출처로 쓴다.
 */
type DirectorySource = {
  name?: unknown;
  role?: unknown;
  roles?: unknown;
  isActive?: unknown;
  approvalStatus?: unknown;
  organizations?: unknown;
  memo?: unknown;
  createdAt?: unknown;
};

/** unknown 필드를 역할 해석 헬퍼가 받는 모양으로 좁힌다(유효성은 헬퍼가 판정한다). */
function asRoleBearer(user: DirectorySource): { role?: UserRole | null; roles?: UserRole[] | null } {
  return user as { role?: UserRole | null; roles?: UserRole[] | null };
}

/**
 * 이 사용자가 디렉터리에 들어가야 하는지. `null`이면 **빠져야 한다**.
 *
 * 조건은 `subscribeWorkers`의 쿼리와 같아야 한다 —
 * 활성(`isActive == true`) + worker/coach 역할 보유. 승인 대기 계정은 로그인 자체가
 * 막혀 있고 isActive도 false지만, 상태가 어긋난 레거시 문서를 대비해 함께 건다.
 */
export function workerDirectoryEntryOf(user: DirectorySource | undefined | null): WorkerDirectoryEntry | null {
  if (!user) return null;
  if (user.isActive !== true) return null;
  if (user.approvalStatus === "pending") return null;
  if (!hasAnyRole(asRoleBearer(user), ["worker", "coach"])) return null;
  const name = typeof user.name === "string" ? user.name : "";
  return {
    name,
    roles: getUserRoles(asRoleBearer(user)),
    ...(Array.isArray(user.organizations) && user.organizations.length > 0
      ? { organizations: user.organizations as string[] }
      : {}),
    ...(typeof user.memo === "string" && user.memo.length > 0 ? { memo: user.memo } : {}),
    ...(typeof user.createdAt === "string" ? { createdAt: user.createdAt } : {}),
  };
}

/** 요약 문서 → `subscribeWorkers`와 같은 모양의 목록. */
export function workerDirectoryToWorkers(data: { entries?: unknown } | undefined): Worker[] {
  const entries = data?.entries;
  if (!entries || typeof entries !== "object") return [];
  return Object.entries(entries as Record<string, WorkerDirectoryEntry>)
    .filter(([, entry]) => entry && typeof entry === "object" && Array.isArray(entry.roles))
    .map(([id, entry]) => ({
      id,
      name: entry.name ?? "",
      // 대표 역할은 roles[0] — users 문서의 role 필드와 같은 규약이다.
      role: entry.roles[0],
      roles: entry.roles,
      isActive: true,
      ...(entry.organizations ? { organizations: entry.organizations } : {}),
      ...(entry.memo ? { memo: entry.memo } : {}),
      createdAt: entry.createdAt ?? "",
    }));
}

/** users 문서 목록 → 요약 문서의 `entries` 맵. 백필·재구축이 쓴다. */
export function buildWorkerDirectoryEntries(
  users: Array<{ uid: string } & DirectorySource>,
): Record<string, WorkerDirectoryEntry> {
  const entries: Record<string, WorkerDirectoryEntry> = {};
  for (const user of users) {
    const entry = workerDirectoryEntryOf(user);
    if (entry) entries[user.uid] = entry;
  }
  return entries;
}
