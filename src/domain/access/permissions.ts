// src/domain/access/permissions.ts
import type { AppUser, Client, Schedule } from "@/types";
import type { ApiErrorCode } from "@/domain/shared/apiErrorCodes";
import { canReadAllClients, getUserRoles, hasAnyRole, hasRole, isCenterViewer, isWorkerOnlyUser } from "@/domain/access/roles";

/**
 * 사용자가 조회(열람)할 수 있는 대상자 목록.
 * admin/coach → 받은 목록 전체(coach는 검색으로 연 대상자만 받는다). 사회복지사 → 담당 대상자 ∪ 본인 팀(teams)의 대상자(팀 미설정 시 담당만). worker → 담당.
 * 편집(쓰기) 권한과는 별개 — 쓰기는 항상 담당 대상자로 제한(서버 경계).
 */
export function getViewableClients(user: AppUser | null, clients: Client[]): Client[] {
  if (!user) return [];
  // 주거코치의 `clients`는 **검색으로 직접 연 대상자**뿐이다(구독하지 않는다) —
  // 그래서 로드된 목록이 곧 열람 범위다. admin은 전체.
  if (hasAnyRole(user, ["admin", "coach"])) return clients;
  if (hasRole(user, "staff")) return clients.filter((c) => staffCanViewClient(user, c));
  if (hasRole(user, "worker")) return getClientsAssignedTo(user, clients);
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
  if (isClientAssignedTo(client, user.uid)) return true;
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

/** 대상자의 담당(`assignedStaffIds` — 사회복지사·지원인력 uid)에 이 사람이 들어 있는가 — 담당 판정의 바닥 식. */
export function isClientAssignedTo(client: { assignedStaffIds?: string[] }, uid: string): boolean {
  return client.assignedStaffIds?.includes(uid) ?? false;
}

/** 표(`domain/shared/apiErrorCodes.ts`) 밖 코드를 넣으면 `Extract`가 지워 반환문이 tsc에서 막힌다. */
export type StaffClientMutationError = Extract<ApiErrorCode, "client-not-found" | "unassigned-client">;

/**
 * 사회복지사가 이미 있는 대상자의 데이터를 **고치거나 지울** 수 없는 이유 — 없으면 null.
 * 담당을 **먼저** 본다 — 범위 밖(담당 아님·없는 대상자)이면 대상자 상태와 무관하게 늘 `unassigned-client`라, 남의 대상자 id로 그 대상자가
 * 지워졌는지 알 수 없다(설계 D3-05). 담당인데 지운(비활성) 대상자는 `client-not-found` — 사회복지사에게는 없는 대상자다(사용자 결정
 * 2026-11-25. 읽기(rules·서버 읽기 경로, B5-012)가 이미 닫혀 있어 화면으로는 닿지 않고, 지우기 전에 열어 둔 탭이나 id를 아는 요청만 온다).
 * 활성은 `isActive === true` 하나다(필드 없는 옛 문서도 지운 대상자). 관리자는 보지 않는다(지운 대상자의 정리는 관리자가 한다).
 * 대상자 설정(`assertStaffCanMutateClient`)·근무의 수정 전 대상자와 삭제(`checkScheduleWrite`·`stageScheduleDeletes`)·할 일 옮기기·지우기·
 * 완료(`/api/todos`·`/api/todos/[id]/done`)·패턴 옮기기·지우기(`/api/patterns`)가 이 하나를 쓴다.
 * ⚠️ 지운 대상자**에게** 저장하는 것은 여기가 아니다 — 근무는 `inactive-client`, 할 일·패턴은 `invalid-client`(각 경로의 계약, 담당 검사 뒤).
 */
export function staffClientMutationError(
  editor: { uid: string; role: "admin" | "staff" },
  client: { isActive?: boolean; assignedStaffIds?: string[] } | undefined,
): StaffClientMutationError | null {
  if (editor.role !== "staff") return null;
  if (!client || !isClientAssignedTo(client, editor.uid)) return "unassigned-client";
  return client.isActive === true ? null : "client-not-found";
}

/**
 * 사회복지사가 이 지원인력 계정을 다룰 수 있는가 — **활성 대상자를 함께 담당하는** 사람(설계 D3-05). 소속·메모 수정
 * (`PATCH /api/admin/users/[uid]`)과 비밀번호 재설정(`/api/admin/reset-password`)이 이 하나를 쓴다. 지운(비활성) 대상자의 담당은 세지
 * 않는다 — 사회복지사에게 지운 대상자는 없는 대상자다(사용자 결정 2026-11-25). 계정 모양(역할이 worker 하나뿐)은
 * `canStaffManageWorkerAccount`(`domain/access/roles.ts`)가 따로 본다 — 둘 다 통과해야 한다.
 */
export function staffLinkedToWorker(
  staffUid: string,
  workerUid: string,
  clients: ReadonlyArray<{ isActive?: boolean; assignedStaffIds?: string[] }>,
): boolean {
  return clients.some((client) =>
    client.isActive === true && isClientAssignedTo(client, staffUid) && isClientAssignedTo(client, workerUid));
}

/**
 * 이 사람이 담당으로 들어 있는 대상자 — **역할을 보지 않는다**(관리자도 자기 담당만).
 * 달력의 '내 담당' 이름 단추처럼 "내가 맡은 사람"을 보일 때 쓴다. 로그아웃이면 빈 목록.
 */
export function getClientsAssignedTo(user: Pick<AppUser, "uid"> | null, clients: Client[]): Client[] {
  if (!user) return [];
  return clients.filter((client) => isClientAssignedTo(client, user.uid));
}

/**
 * 사용자의 담당 클라이언트 목록(조회 범위 축) — admin·coach는 받은 목록 전체, staff·worker는 담당.
 * ⚠️ 근무·할 일을 **새로 넣을 대상자**는 `getAssignableClients`다 — 주거코치 겸직(coach+staff)과 지원인력에서 값이 다르다
 *    (assignmentFilters.test.ts가 두 함수의 차이를 고정한다).
 */
export function getAssignedClients(user: AppUser | null, clients: Client[]): Client[] {
  if (!user) return [];
  // coach는 로드된 것이 곧 연 대상자다(getViewableClients와 같은 이유).
  if (hasAnyRole(user, ["admin", "coach"])) return clients;
  if (hasAnyRole(user, ["staff", "worker"])) return getClientsAssignedTo(user, clients);
  return [];
}

/**
 * 근무·할 일을 새로 넣을 때 고를 수 있는 대상자 — 서버 쓰기 판정과 같은 규칙이다(`requireScheduleEditor`가
 * admin을 staff보다 앞세운다): admin이 있으면 전체, staff(관리자 아님)면 담당만. 편집 권한이 없는 역할은 창이
 * 읽기 전용이라 거르지 않는다. 일괄 작성·근무 창·할 일 창·CSV 가져오기가 같은 값을 쓴다(B1-003).
 */
export function getAssignableClients(user: AppUser | null, clients: Client[]): Client[] {
  if (user && hasRole(user, "staff") && !hasRole(user, "admin")) return getClientsAssignedTo(user, clients);
  return clients;
}

/**
 * 대상자에 배정할 수 있는 지원인력 — 대상자를 고르기 전(`undefined`)이면 전체, 고르면 담당 목록에 든 인력만.
 * 서버(`invalid-assignment`)와 같은 규칙이라 담당 목록이 아예 없는 옛 대상자 문서는 아무도 없다(A5-020 — 예전 화면은
 * 이때 전체 인력을 보여 줘 고른 인력이 저장에서 이유 없이 거부됐다). 일괄 작성·근무 창·패턴 창이 같은 값을 쓴다.
 */
export function getAssignableWorkers<T extends { id: string }>(
  client: { assignedStaffIds?: string[] } | undefined,
  workers: T[],
): T[] {
  if (!client) return workers;
  return workers.filter((worker) => isClientAssignedTo(client, worker.id));
}

/**
 * 사용자가 볼 수 있는 근무 — admin 전체 / 순수 지원인력은 본인 근무 / 그 밖(사회복지사·주거코치 겸직)은 열람 가능한
 * 대상자(`getViewableClients`)의 근무. 달력 화면과 시나리오 복제 원본이 같은 값을 써야 화면에 없는 근무가 복제되지 않는다(A5-054).
 */
export function filterSchedulesForUser(user: AppUser | null, schedules: Schedule[], clients: Client[]): Schedule[] {
  if (!user) return [];
  if (canReadAllClients(user)) return schedules;
  if (isWorkerOnlyUser(user)) return schedules.filter((schedule) => schedule.workerId === user.uid);
  const viewableIds = new Set(getViewableClients(user, clients).map((client) => client.id));
  return schedules.filter((schedule) => viewableIds.has(schedule.clientId));
}

/**
 * 달력의 "전체 대상자" 동작에 사용할 범위.
 * 사회복지사는 센터 전체를 조회할 수 있어도 일괄 선택은 담당 대상자로 제한한다.
 * 관리자는 담당 배정과 무관하게 센터 전체를 선택한다.
 */
export function getCalendarSelectAllClientIds(user: AppUser | null, clients: Client[]): string[] {
  if (!user) return [];
  if (hasRole(user, "admin")) return clients.map((client) => client.id);
  if (hasRole(user, "staff")) return getClientsAssignedTo(user, clients).map((client) => client.id);
  return clients.map((client) => client.id);
}

/**
 * 사용자가 특정 클라이언트를 담당하는지 확인
 */
export function isAssignedToClient(user: AppUser | null, clientId: string, clients: Client[]): boolean {
  if (!user) return false;
  if (hasRole(user, "admin")) return true;

  const client = clients.find((c) => c.id === clientId);
  return client ? isClientAssignedTo(client, user.uid) : false;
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
  return getClientsAssignedTo(user, clients).map((client) => client.id);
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
  return getClientsAssignedTo(user, clients).map((client) => client.id);
}

/**
 * 근무 저장 전 검증 조회(겹침·한도)에 쓰는 대상자 스코프.
 *
 * `getCalendarClientScope`와 달리 **달력 필터 선택을 반영하지 않는다** — 화면에서 대상자
 * 한 명만 보고 있어도 검증은 읽을 수 있는 범위 전체를 봐야 하기 때문이다.
 * 반환 범위는 firestore.rules의 schedules 읽기 조건(admin 전체 / staff는 담당 ∪ 팀 /
 * worker는 담당 대상자의 본인 근무 / coach는 읽기 없음)과 일치시킨다. 이보다 넓으면 쿼리 전체가
 * permission-denied로 거부되고, 좁히면 검증 근거가 불필요하게 줄어든다.
 *
 * null은 "스코프 없이 조회해도 되는 사용자"(admin)를 뜻한다. coach는 빈 배열이다.
 */
export function getValidationClientScope(user: AppUser | null, clients: Client[]): string[] | null {
  if (!user) return [];
  if (hasRole(user, "admin")) return null;
  // coach는 근무를 편집하지 않으므로 검증 조회도 필요 없다. 열려 있어도 rules가 막는다.
  if (hasRole(user, "coach")) return [];
  return getViewableClients(user, clients).map((client) => client.id);
}
