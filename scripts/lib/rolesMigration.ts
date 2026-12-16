// scripts/lib/rolesMigration.ts
// `migrate:roles`의 계획 — 어느 사용자 문서에 `roles`를 채우고, 인력 디렉터리(`directories/workers`)의 어느 항목을 함께 고치는지.
// 원본을 고치는 경로는 파생도 고친다(설계 D2-02 — E7 ③): 스크립트가 이 계획대로 사용자 쓰기와 디렉터리 병합을 **같은 배치**로 커밋한다.
//
// 디렉터리 항목의 역할은 `getUserRoles`(옛 `role` 폴백 포함)로 만들므로, 백필 자체는 항목을 바꾸지 않는다. 그래서 디렉터리는
// 그 사람의 항목이 지금 문서에서 나올 항목과 **다를 때만** 고친다 — 다른 경로가 디렉터리를 거치지 않고 users를 고쳐 이미 낡은 항목이다.
// 디렉터리가 완성본이 아니면(없음·조각) 견주지 않는다 — 앱이 원본에서 통째로 다시 만든다(`src/server/directory/rebuildDerivedDocs.ts`).
import { getUserRoles, rolesShape } from "@/domain/access/roles";
import { isCompleteWorkerDirectory, workerDirectoryEntryOf } from "@/domain/access/workerDirectory";
import type { UserRole } from "@/types";

type WorkerDirectoryEntry = NonNullable<ReturnType<typeof workerDirectoryEntryOf>>;

export interface RolesUserDoc {
  id: string;
  data: Record<string, unknown>;
}

export interface RolesUpdate {
  id: string;
  /** 변경 기록의 before — 없던 키는 null. */
  beforeRoles: unknown;
  roles: UserRole[];
  /** 고친 뒤의 문서에서 나올 디렉터리 항목이 지금 디렉터리와 다를 때만 — after가 null이면 항목을 지운다. */
  directory?: { before: unknown; after: WorkerDirectoryEntry | null };
}

export interface RolesMigrationPlan {
  updates: RolesUpdate[];
  /** 이미 유효한 roles 배열 */
  skipped: number;
  /** role·roles 어디에도 아는 역할이 없어 건너뛴 문서 id */
  invalid: string[];
  /** 디렉터리가 완성본이 아니라 항목을 견주지 않았다. */
  directoryIncomplete: boolean;
}

/** 키 순서와 무관하게 같은 값인가 — 저장된 항목은 Firestore가 돌려준 맵이라 키 순서를 믿지 않는다. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value as Record<string, unknown>).sort()
      .map((key) => [key, canonical((value as Record<string, unknown>)[key])]));
  }
  return value;
}

function sameEntry(stored: unknown, expected: WorkerDirectoryEntry | null): boolean {
  if (expected === null) return stored === undefined || stored === null;
  return JSON.stringify(canonical(stored)) === JSON.stringify(canonical(expected));
}

export function planRolesMigration(
  users: readonly RolesUserDoc[],
  directory: Record<string, unknown> | undefined,
): RolesMigrationPlan {
  const directoryComplete = isCompleteWorkerDirectory(directory);
  const storedEntries = (directoryComplete && directory?.entries && typeof directory.entries === "object"
    ? directory.entries
    : {}) as Record<string, unknown>;
  const plan: RolesMigrationPlan = { updates: [], skipped: 0, invalid: [], directoryIncomplete: !directoryComplete };

  for (const { id, data } of users) {
    if (rolesShape(data.roles) === "valid") {
      plan.skipped += 1;
      continue;
    }
    const roles = getUserRoles({ role: data.role as UserRole | undefined, roles: data.roles as UserRole[] | undefined });
    if (roles.length === 0) {
      plan.invalid.push(id);
      continue;
    }
    const update: RolesUpdate = { id, beforeRoles: data.roles ?? null, roles };
    if (directoryComplete) {
      const expected = workerDirectoryEntryOf({ ...data, roles });
      if (!sameEntry(storedEntries[id], expected)) update.directory = { before: storedEntries[id] ?? null, after: expected };
    }
    plan.updates.push(update);
  }
  return plan;
}
