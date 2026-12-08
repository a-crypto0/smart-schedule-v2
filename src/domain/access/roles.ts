// src/domain/access/roles.ts
// 멀티롤 지원을 위한 순수 헬퍼 — Firebase 의존성 없음 (서버/클라이언트 공용)
//
// 사용자는 여러 역할을 동시에 가질 수 있습니다(예: 주거코치 + 지원인력).
// 권한/가시성은 "보유한 역할 중 하나라도 허용하면 허용"하는 합집합(union) 의미로 동작합니다.
// 레거시 단일 `role` 필드만 가진 문서도 `[role]`로 해석해 하위 호환됩니다.

import type { UserRole } from "@/types";

/**
 * 역할 코드표(설계 D5-01) — 표 선언 순서 = 우선순위(권한이 높은 순, `primaryRole`·정렬). 라벨은 화면·계정 CSV(한글 역할명),
 * 배지는 계정 목록(Tailwind 리터럴). rules의 역할 문자열은 `firestore.rules` `rolesOf()`가 따로 적는다.
 */
export const ROLE_TABLE = {
  admin: { label: "관리자", badge: "bg-red-100 text-red-700 border-red-200" },
  staff: { label: "사회복지사", badge: "bg-blue-100 text-blue-700 border-blue-200" },
  coach: { label: "주거코치", badge: "bg-purple-100 text-purple-700 border-purple-200" },
  worker: { label: "지원인력", badge: "bg-emerald-100 text-emerald-700 border-emerald-200" },
} as const satisfies Record<UserRole, { label: string; badge: string }>;

export const ALL_ROLES = Object.keys(ROLE_TABLE) as readonly UserRole[];

/** 역할 라벨 — 모르는 값은 그대로(옛 문서). */
export function roleLabel(role: string): string {
  return isUserRole(role) ? ROLE_TABLE[role].label : role;
}

/** 여러 역할을 한 줄 라벨로(예: "주거코치·지원인력"). */
export function formatRoleLabels(roles: readonly string[] | undefined): string {
  return (roles ?? []).map(roleLabel).join("·");
}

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

/**
 * 저장된 `roles`의 모양 — rules(`rolesOf()`)와 이 파일(`getUserRoles`)이 같게 보는지 가른다(B5-023 · 설계 D3-02).
 * `missing`(키 없음)은 둘 다 옛 `role`로 보고, `mixed`(아는 값 + 모르는 값)는 둘 다 아는 값만 본다.
 * `empty`·`unknown-only`·`not-array`(문자열·맵)는 서버가 `role`로 폴백하지만 rules는 그렇지 않다 — 고치면 그 계정의 권한이
 * `role` 값으로 정해지므로 사람이 확인한다(`ROLE_SHAPES_NEEDING_REVIEW` — `migrate:roles`가 목록을 보이고 멈춘다, `check:legacy`가 센다).
 */
export type RolesShape = "valid" | "missing" | "empty" | "unknown-only" | "mixed" | "not-array";

export const ROLE_SHAPES_NEEDING_REVIEW: readonly RolesShape[] = ["empty", "unknown-only", "not-array"];

export function rolesShape(roles: unknown): RolesShape {
  if (roles === undefined) return "missing";
  if (!Array.isArray(roles)) return "not-array";
  if (roles.length === 0) return "empty";
  const known = roles.filter(isUserRole).length;
  if (known === 0) return "unknown-only";
  return known === roles.length ? "valid" : "mixed";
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

/**
 * 활성 관리자인가 — 사용자 문서가 활성(`isActive === true`)이고 관리자 역할이 있다(겸직·옛 `role` 문서 포함).
 * 승인 대기 계정은 비활성이라 세지 않는다. 마지막 활성 관리자 보호(B5-015 — 계정 사용 중지·관리자 역할 빼기,
 * `server/access/activeAdmins.ts`)가 이것으로 센다.
 */
export function isActiveAdmin(user: (NonNullable<RoleBearer> & { isActive?: boolean }) | null | undefined): boolean {
  return user?.isActive === true && hasRole(user, "admin");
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
/**
 * 사회복지사가 이 계정의 비밀번호 재설정·소속·메모 편집을 할 수 있는가(대상 쪽 술어).
 * **worker 하나만 가진 계정**일 때만 참이다.
 *
 * 역할은 합집합이라 `hasRole(target, "worker")`만 보면 다른 역할을 겸한 계정도 통과하고,
 * 재설정 응답의 임시 비밀번호로 로그인하면 겸한 역할의 권한까지 얻는다.
 * - admin·staff 겸직: staff가 겸직 관리자 계정을 탈취하는 것이 에뮬레이터에서 재현됐다(A3-001).
 * - coach 겸직: 주거코치는 `/api/clients/search`(전 활성 대상자 이름)와 `/api/schedules/by-clients`
 *   (활성 대상자 누구의 월 근무든)를 쓴다. staff에게는 담당 ∪ 팀 밖이라 일부러 막아 둔 열람이다.
 * 그래서 겸직 계정은 관리자만 다룬다. 금지 역할을 나열하지 않고 "worker 하나뿐"으로 판정해,
 * 역할이 새로 생겨도 그 역할을 겸한 계정은 기본으로 막힌다. (지금은 `isWorkerOnlyUser`와 결과가
 * 같지만 그쪽은 화면 모드 술어라 권한 판정과 묶지 않는다.)
 * 서버 라우트(reset-password·users/[uid])와 홈 "담당 지원인력" 카드가 이 하나를 쓴다.
 */
export const canStaffManageWorkerAccount = (target: RoleBearer): boolean => {
  const owned = getUserRoles(target);
  return owned.length === 1 && owned[0] === "worker";
};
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
 * firestore.rules에서 **worker 분기만** 남는 사용자 — worker 역할이 있고 admin·staff가 아니다.
 * 주거코치에게는 clients·schedules·todos 읽기가 아예 없으므로 coach를 겸해도 같다.
 *
 * 이 사용자의 직접 읽기는 셋 다 좁다. 목록 쿼리에 조건이 빠지면 **쿼리 전체가 거부된다**:
 * - `schedules`: 본인 workerId 축(`workerId == uid` + 담당 대상자)만 — 아래 `readsOwnSchedulesOnly`.
 * - `todos`: 담당 대상자이면서 `visibleToWorkers == true`인 것만(B5-013).
 * - `clients`: 직접 읽지 못한다 — 담당 대상자 요약을 `/api/clients/mine`으로 받는다(B5-011).
 *
 * 화면 모드 술어 `isWorkerOnlyUser`(코치 겸직이면 false)로 가르면 주거코치+지원인력 겸직이 거부되는
 * 구독으로 떨어진다(A6-004, 홈이 로딩에서 멈춤). 직접 읽기의 모양을 고를 때는 이 술어를 쓴다.
 * 근무표 현황도 이 술어로 본인 요약을 고른다 — 대상자 한도·바우처를 읽지 못하는 계정이라 대상자 배정 표가
 * 비기 때문이다(겸직은 본인 요약만, 업무 결정 2026-11-10).
 */
export const readsAsWorkerOnly = (user: RoleBearer): boolean =>
  hasRole(user, "worker") && !hasAnyRole(user, ["admin", "staff"]);

/** `schedules`를 **본인 workerId 축으로만** 직접 읽을 수 있는 사용자 — `readsAsWorkerOnly`와 같다(근무 축 이름). */
export const readsOwnSchedulesOnly = readsAsWorkerOnly;

/**
 * 임의의 입력을 유효한 역할 배열로 정규화.
 * 중복 제거 + 유효 역할만 + 우선순위 순서 고정. 비어 있으면 빈 배열.
 * ⚠️ 모르는 값은 버린다 — 요청 본문은 `parseRolesInput`으로 받는다(모르는 값 400).
 */
export function normalizeRoles(input: unknown): UserRole[] {
  const list = Array.isArray(input) ? input : [input];
  const owned = new Set<UserRole>();
  for (const value of list) {
    if (isUserRole(value)) owned.add(value);
  }
  return ALL_ROLES.filter((role) => owned.has(role));
}

/**
 * 요청 본문의 역할 — 배열이고 값이 모두 아는 역할이며 1개 이상이어야 한다. 아니면 400 `invalid-roles`.
 * 모르는 값을 버리고 저장하면 보낸 사람이 고른 역할과 저장된 역할이 조용히 달라진다(설계 D5-04).
 * 계정 생성·수정·가입 승인이 쓴다. 문자열 하나(`"admin"`)도 배열이 아니라 거부한다(B2-012 — 역할은 `roles` 배열로만).
 */
export function parseRolesInput(input: unknown): UserRole[] {
  if (!Array.isArray(input) || input.length === 0 || !input.every(isUserRole)) throw new Error("invalid-roles");
  return normalizeRoles(input);
}
