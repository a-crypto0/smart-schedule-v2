import type { AppUser, Client, Schedule } from "@/types";
import { canReadAllClients, getUserRoles, hasAnyRole, hasRole, isCenterViewer } from "@/domain/access/roles";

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
  // 주거코치의 `clients`는 **검색으로 직접 연 대상자**뿐이다(구독하지 않는다) —
  // 그래서 로드된 목록이 곧 열람 범위다. admin은 전체.
  if (hasAnyRole(user, ["admin", "coach"])) return clients;
  if (hasRole(user, "staff")) return clients.filter((c) => staffCanViewClient(user, c));
  if (hasRole(user, "worker")) {
    return clients.filter((c) => c.assignedStaffIds?.includes(user.uid) ?? false);
  }
  return [];
}

/**
 * 사회복지사가 이 대상자를 **열람**할 수 있는가 — `담당 ∪ 팀`.
 *
 * rules(`clients` read)와 같은 술어다. 서버 라우트와 클라이언트가 이 하나를 같이 봐야
 * "규칙은 허용하는데 화면이 안 불러오는" 어긋남이 안 생긴다.
 * ⚠️ rules는 이 술어 **앞에** `isActive == true`를 본다(지운 대상자는 admin만, B5-012). 이 함수는 활성
 * 여부를 보지 않으므로, 대상자 문서를 직접 읽는 서버 경로는 `isActive === true`를 먼저 확인한다
 * (`by-clients`·`worker-summary`). 화면은 활성 대상자만 구독하므로 따로 볼 필요가 없다.
 * ⚠️ 쓰기는 별개다 — 항상 담당 대상자로 제한한다(`assertStaffCanMutateClient`).
 */
export function staffCanViewClient(
  user: { uid: string; teams?: string[] },
  client: { assignedStaffIds?: string[]; team?: string },
): boolean {
  if (client.assignedStaffIds?.includes(user.uid)) return true;
  const teams = user.teams ?? [];
  return client.team != null && teams.includes(client.team);
}

/**
 * 여러 축으로 나눠 구독한 대상자 목록을 하나로 합친다(중복 제거 + 이름순).
 *
 * Firestore는 `담당 OR 팀`을 한 쿼리로 못 하므로 구독을 나눠 걸고 여기서 합친다.
 * 축마다 자기 스냅샷 배열을 통째로 갈아끼우고, 합칠 때 id로 중복을 없앤다 —
 * 두 축에 모두 걸린 대상자가 두 번 나오면 목록·선택기가 전부 어긋난다.
 */
export function mergeClientSources(sources: Client[][]): Client[] {
  const byId = new Map<string, Client>();
  for (const source of sources) {
    for (const client of source) byId.set(client.id, client);
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, "ko"));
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
  // coach는 로드된 것이 곧 연 대상자다(getViewableClients와 같은 이유).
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

/**
 * 이월 계산용 과거 사용량(`/api/reports/monthly-usage`) 세션 캐시 키.
 *
 * 응답 범위는 **역할이 정한다** — 서버가 admin에겐 전체, staff에겐 담당 ∪ 팀 대상자만
 * 돌려준다(주거코치·지원인력은 받지 않는다. 달력 대상자 필터는 요청에 들어가지도 않는다). 그래서 키에 달력 선택을 넣으면
 * 내용이 똑같은 응답을 대상자를 고를 때마다 다시 받게 된다 — 스코프를 키에서 뺀다.
 */
export function historicalCacheKey(user: AppUser, year: number, month: number): string {
  const roleKey = getUserRoles(user).join("+");
  return `historical-${user.uid}-${roleKey}-${year}-${month}`;
}

export function getDefaultClientScope(user: AppUser, clients: Client[]): string[] | null {
  // ⚠️ coach는 더 이상 무스코프가 아니다 — 연 대상자만 본다(rules에서도 전체 접근을 뺐다).
  if (hasRole(user, "coach") && !hasRole(user, "admin")) return clients.map((client) => client.id);
  if (hasRole(user, "admin")) return null;
  return clients
    .filter((client) => client.assignedStaffIds?.includes(user.uid) ?? false)
    .map((client) => client.id);
}

/**
 * 달력이 **구독할** 대상자 범위. `null`(무스코프 = 센터 전체 조회)을 절대 돌려주지 않는다.
 *
 * ⚠️ 달력은 대상자를 고르기 전에는 근무를 **한 건도 그리지 않는다**
 * (`useCalendarViewModel`의 `filteredSchedules`가 빈 선택에서 `[]`를 반환).
 * 그런데 예전 `getVisibleClientScope`는 빈 선택을 `getDefaultClientScope`로 흘려보내
 * admin·coach에게 `null`을 돌려줬고, 그 결과 **화면에 그리지도 않을 월 전체(≈6,000건)를
 * 매 진입마다 읽고 통째로 버렸다** — 무료 한도를 태우던 최대 단일 소비원이다.
 *
 * 빈 배열은 "조회하지 않는다"는 뜻이다(구독 헬퍼가 쿼리 없이 `[]`를 콜백한다).
 * 지원인력은 대상자 선택 UI가 없고 본인 근무를 그대로 보므로 담당 범위를 그대로 쓴다.
 */
export function getCalendarClientScope(
  user: AppUser,
  clients: Client[],
  explicitlySelectedIds: string[],
): string[] {
  // 대상자 필터 UI가 있는 역할(admin·staff·coach) — 고른 대상자만 읽는다.
  if (isCenterViewer(user)) return explicitlySelectedIds;
  return clients
    .filter((client) => client.assignedStaffIds?.includes(user.uid) ?? false)
    .map((client) => client.id);
}

/**
 * 근무 저장 전 검증 조회(겹침·한도)에 쓰는 대상자 스코프.
 *
 * `getCalendarClientScope`와 달리 **달력 필터 선택을 반영하지 않는다** — 화면에서 대상자
 * 한 명만 보고 있어도 검증은 읽을 수 있는 범위 전체를 봐야 하기 때문이다.
 * 반환 범위는 firestore.rules의 schedules 읽기 조건(admin·coach 전체 /
 * staff는 담당 ∪ 팀 / worker는 담당)과 일치시킨다. 이보다 넓으면 쿼리 전체가
 * permission-denied로 거부되고, 좁히면 검증 근거가 불필요하게 줄어든다.
 *
 * null은 "스코프 없이 조회해도 되는 사용자"(admin·coach)를 뜻한다.
 */
export function getValidationClientScope(user: AppUser | null, clients: Client[]): string[] | null {
  if (!user) return [];
  if (hasRole(user, "admin")) return null;
  // coach는 근무를 편집하지 않으므로 검증 조회도 필요 없다. 열려 있어도 rules가 막는다.
  if (hasRole(user, "coach")) return [];
  return getViewableClients(user, clients).map((client) => client.id);
}
