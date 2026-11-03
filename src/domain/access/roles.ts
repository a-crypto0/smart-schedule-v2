// src/domain/access/roles.ts
// 멀티롤 지원을 위한 순수 헬퍼 — Firebase 의존성 없음 (서버/클라이언트 공용)
//
// 사용자는 여러 역할을 동시에 가질 수 있습니다(예: 주거코치 + 지원인력).
// 권한/가시성은 "보유한 역할 중 하나라도 허용하면 허용"하는 합집합(union) 의미로 동작합니다.
// 레거시 단일 `role` 필드만 가진 문서도 `[role]`로 해석해 하위 호환됩니다.

import type { UserRole } from "@/types";

// 우선순위(권한이 높은 순) — primaryRole 계산과 정렬에 사용
export const ALL_ROLES: readonly UserRole[] = ["admin", "staff", "coach", "worker"] as const;

type RoleBearer = { role?: UserRole | null; roles?: UserRole[] | null } | null | undefined;

function isUserRole(value: unknown): value is UserRole {
  return typeof value === "string" && (ALL_ROLES as readonly string[]).includes(value);
}

/** 문서/사용자의 역할 목록을 반환. `roles` 우선, 없으면 레거시 `role` 단일값으로 폴백. */
export function getUserRoles(user: RoleBearer): UserRole[] {
  if (!user) return [];
  if (Array.isArray(user.roles) && user.roles.length > 0) {
    const filtered = user.roles.filter(isUserRole);
    if (filtered.length > 0) return [...new Set(filtered)];
  }
  return isUserRole(user.role) ? [user.role] : [];
}

export function hasRole(user: RoleBearer, role: UserRole): boolean {
  return getUserRoles(user).includes(role);
}

export function hasAnyRole(user: RoleBearer, roles: UserRole[]): boolean {
  const owned = getUserRoles(user);
  return roles.some((role) => owned.includes(role));
}

/** 표시/저장용 대표 역할 — 권한 높은 순으로 첫 번째 보유 역할. */
export function primaryRole(user: RoleBearer): UserRole | undefined {
  const owned = getUserRoles(user);
  return ALL_ROLES.find((role) => owned.includes(role));
}

// ── 역량(capability) 헬퍼 — 합집합 의미 ─────────────────────────────
/** 근무/할일/패턴 등 운영 데이터를 생성·수정할 수 있는가 (admin 또는 staff) */
export const canEditScheduling = (user: RoleBearer): boolean => hasAnyRole(user, ["admin", "staff"]);
/**
 * 센터 전체 클라이언트/근무/할일을 조회할 수 있는가 (**admin만**).
 *
 * 사회복지사는 담당 ∪ 팀으로 좁혀지고, 주거코치는 대상자를 **검색으로 하나씩 열어** 볼 뿐
 * 전체 명단을 가질 수 없다(firestore.rules에서 clients·schedules·todos 접근을 뺐다).
 * 열람은 `/api/clients/search`·`/api/schedules/by-clients` 서버 경계를 거친다.
 */
export const canReadAllClients = (user: RoleBearer): boolean => hasRole(user, "admin");
/**
 * worker 전용(본인 근무 중심) UI가 아닌 상급 뷰어인가 (admin/staff/coach).
 * 주거코치 근무/설정·인력 디렉터리·센터 공통 할일 등 "담당 대상자 데이터가 아닌" 조회 게이트에 쓴다.
 * (전체 대상자 데이터 조회는 canReadAllClients, 담당 대상자만 보는 staff는 여기 포함되지만 canReadAllClients엔 미포함.)
 */
export const isCenterViewer = (user: RoleBearer): boolean => hasAnyRole(user, ["admin", "staff", "coach"]);
/** 계정/설정 관리 권한 (admin) */
export const canManageAccounts = (user: RoleBearer): boolean => hasRole(user, "admin");
/**
 * 사회복지사가 이 계정의 비밀번호 재설정·소속·메모 편집을 할 수 있는가(대상 쪽 술어).
 *
 * 역할은 합집합이라 `hasRole(target, "worker")`만 보면 worker를 겸한 admin·staff도 통과한다 —
 * staff가 겸직 관리자의 비밀번호를 재설정하고 응답의 임시 비밀번호로 로그인해 관리자 권한을
 * 얻는 것이 에뮬레이터에서 재현됐다(A3-001). 상위 권한을 하나라도 겸하면 관리자만 다룬다.
 * 서버 라우트(reset-password·users/[uid])와 홈 "담당 지원인력" 카드가 이 하나를 쓴다.
 */
export const canStaffManageWorkerAccount = (target: RoleBearer): boolean =>
  hasRole(target, "worker") && !hasAnyRole(target, ["admin", "staff"]);
/**
 * 대상자 데이터를 **직접 읽지 못하는** 순수 주거코치인지.
 *
 * 주거코치는 대상자 명단을 가질 수 없다 — firestore.rules에서 `clients`·`schedules`·`todos`
 * 접근을 뺐고, 열람은 `/api/clients/search`·`/api/schedules/by-clients` 서버 경계를 거친다.
 * 겸직으로 admin·staff·worker를 함께 가지면 그쪽 권한으로 동작하므로 false다.
 */
export const isCoachOnlyUser = (user: RoleBearer): boolean =>
  hasRole(user, "coach") && !hasAnyRole(user, ["admin", "staff", "worker"]);

/** 전체 조회 권한이 없는 순수 지원인력 — 본인 근무 중심 UI(아젠다 기본, 다음 근무 강조)를 보여줄 대상 */
export const isWorkerOnlyUser = (user: RoleBearer): boolean =>
  hasRole(user, "worker") && !isCenterViewer(user);

/**
 * 임의의 입력을 유효한 역할 배열로 정규화.
 * 중복 제거 + 유효 역할만 + 우선순위 순서 고정. 비어 있으면 빈 배열.
 */
export function normalizeRoles(input: unknown): UserRole[] {
  const list = Array.isArray(input) ? input : [input];
  const owned = new Set<UserRole>();
  for (const value of list) {
    if (isUserRole(value)) owned.add(value);
  }
  return ALL_ROLES.filter((role) => owned.has(role));
}
