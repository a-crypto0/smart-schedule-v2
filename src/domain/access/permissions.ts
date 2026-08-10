import type { AppUser, Client, Schedule } from "@/types";
import { canReadAllClients, getUserRoles, hasAnyRole, hasRole } from "@/domain/access/roles";

/**
 * 사용자가 특정 클라이언트를 볼 수 있는지 확인
 */
/**
 * 사용자가 조회(열람)할 수 있는 대상자 목록.
 * admin/coach → 전체. 사회복지사 → 담당 대상자 ∪ 본인 팀(teams)의 대상자(팀 미설정 시 담당만). worker → 담당.
 * 편집(쓰기) 권한과는 별개 — 쓰기는 항상 담당 대상자로 제한(서버 경계).
 */
export function getViewableClients(user: AppUser | null, clients: Client[]): Client[] {
  if (!user) return [];
  if (hasAnyRole(user, ["admin", "coach"])) return clients;
  const teams = user.teams ?? [];
  if (hasRole(user, "staff") && teams.length > 0) {
    return clients.filter(
      (c) => (c.team != null && teams.includes(c.team)) || (c.assignedStaffIds?.includes(user.uid) ?? false),
    );
  }
  if (hasAnyRole(user, ["staff", "worker"])) {
    return clients.filter((c) => c.assignedStaffIds?.includes(user.uid) ?? false);
  }
  return [];
}

export function canViewClient(user: AppUser | null, clientId: string, clients: Client[]): boolean {
  if (!user) return false;
  // admin/coach: 모든 클라이언트 조회 가능
  if (canReadAllClients(user)) return true;
  // 사회복지사(팀 ∪ 담당)·지원인력(담당)
  return getViewableClients(user, clients).some((c) => c.id === clientId);
}

/**
 * 사용자가 특정 클라이언트의 스케줄을 수정할 수 있는지 확인
 */
export function canEditSchedule(user: AppUser | null, schedule: Schedule, clients: Client[]): boolean {
  if (!user) return false;
  if (hasRole(user, "admin")) return true;
  if (!hasRole(user, "staff")) return false;

  const client = clients.find((c) => c.id === schedule.clientId);
  if (!client) return false;

  // staff: 담당 클라이언트의 스케줄만 수정 가능
  return client.assignedStaffIds?.includes(user.uid!) ?? false;
}

/**
 * 사용자의 담당 클라이언트 목록 반환
 */
export function getAssignedClients(user: AppUser | null, clients: Client[]): Client[] {
  if (!user) return [];
  if (hasAnyRole(user, ["admin", "coach"])) return clients;
  if (hasAnyRole(user, ["staff", "worker"])) {
    return clients.filter((c) => c.assignedStaffIds?.includes(user.uid!));
  }
  return [];
}

/**
 * 달력의 "전체 대상자" 동작에 사용할 범위.
 * 사회복지사는 센터 전체를 조회할 수 있어도 일괄 선택은 담당 대상자로 제한한다.
 * 관리자는 담당 배정과 무관하게 센터 전체를 선택한다.
 */
export function getCalendarSelectAllClientIds(user: AppUser | null, clients: Client[]): string[] {
  if (!user) return [];
  if (hasRole(user, "admin")) return clients.map((client) => client.id);
  if (hasRole(user, "staff")) {
    return clients
      .filter((client) => client.assignedStaffIds?.includes(user.uid) ?? false)
      .map((client) => client.id);
  }
  return clients.map((client) => client.id);
}

/**
 * 사용자가 특정 클라이언트를 담당하는지 확인
 */
export function isAssignedToClient(user: AppUser | null, clientId: string, clients: Client[]): boolean {
  if (!user) return false;
  if (hasRole(user, "admin")) return true;

  const client = clients.find((c) => c.id === clientId);
  if (!client) return false;

  return client.assignedStaffIds?.includes(user.uid!) ?? false;
}

/**
 * Worker의 근무시간과 할일/일정의 시간이 겹치는지 확인
 */
export function isTimeOverlap(
  workerSchedules: Schedule[],
  itemStartTime?: string,
  itemEndTime?: string
): boolean {
  // 할일/일정에 시간이 없으면 모두 표시
  if (!itemStartTime || !itemEndTime) return true;

  return workerSchedules.some((ws) => {
    const workerStart = ws.startTime;
    const workerEnd = ws.endTime;
    if (!workerStart || !workerEnd) return false;

    // 시간 비교 (HH:MM 형식)
    return !(itemEndTime <= workerStart || itemStartTime >= workerEnd);
  });
}

/**
 * 클라이언트 스코프 배열의 내용 기반 키. 같은 내용이면 같은 문자열이 나오므로,
 * 매 렌더마다 새 배열이 만들어지는 스코프 계산 결과를 useMemo로 안정화할 때 쓴다
 * (구독 effect의 deps에 배열 identity가 들어가면 불필요한 재구독=재과금이 발생한다).
 */
export function clientScopeKey(clientScope: string[] | null): string {
  return clientScope === null ? "all" : [...clientScope].sort().join(",") || "none";
}

export function historicalCacheKey(
  user: AppUser,
  year: number,
  month: number,
  clientScope: string[] | null = null,
): string {
  const scopeKey = clientScopeKey(clientScope);
  const roleKey = getUserRoles(user).join("+");
  return `historical-${user.uid}-${roleKey}-${year}-${month}-${scopeKey}`;
}

export function getDefaultClientScope(user: AppUser, clients: Client[]): string[] | null {
  if (hasAnyRole(user, ["admin", "coach"])) return null;
  return clients
    .filter((client) => client.assignedStaffIds?.includes(user.uid) ?? false)
    .map((client) => client.id);
}

export function getVisibleClientScope(
  user: AppUser,
  clients: Client[],
  explicitlySelectedIds: string[],
): string[] | null {
  if (hasAnyRole(user, ["admin", "staff"]) && explicitlySelectedIds.length > 0) {
    return explicitlySelectedIds;
  }
  return getDefaultClientScope(user, clients);
}

/**
 * 근무 저장 전 검증 조회(겹침·한도)에 쓰는 대상자 스코프.
 *
 * `getVisibleClientScope`와 달리 **달력 필터 선택을 반영하지 않는다** — 화면에서 대상자
 * 한 명만 보고 있어도 검증은 읽을 수 있는 범위 전체를 봐야 하기 때문이다.
 * 반환 범위는 firestore.rules의 schedules 읽기 조건(admin·coach 전체 /
 * staff는 담당 ∪ 팀 / worker는 담당)과 일치시킨다. 이보다 넓으면 쿼리 전체가
 * permission-denied로 거부되고, 좁히면 검증 근거가 불필요하게 줄어든다.
 *
 * null은 "스코프 없이 조회해도 되는 사용자"(admin·coach)를 뜻한다.
 */
export function getValidationClientScope(user: AppUser | null, clients: Client[]): string[] | null {
  if (!user) return [];
  if (hasAnyRole(user, ["admin", "coach"])) return null;
  return getViewableClients(user, clients).map((client) => client.id);
}
