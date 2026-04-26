import type { AppUser, Client, Schedule, Todo } from "@/types";

/**
 * 사용자가 특정 클라이언트를 볼 수 있는지 확인
 */
export function canViewClient(user: AppUser | null, clientId: string, clients: Client[]): boolean {
  if (!user) return false;
  if (user.role === "houseCoach") return true; // 주거코치는 모든 클라이언트 조회 가능

  const client = clients.find((c) => c.id === clientId);
  if (!client) return false;

  // admin/staff: 비담당 클라이언트도 조회 가능
  // worker: 담당 클라이언트만 조회 가능
  if (user.role === "worker") {
    return client.assignedStaffIds?.includes(user.uid!) ?? false;
  }

  return user.role === "admin" || user.role === "staff";
}

/**
 * 사용자가 특정 클라이언트의 스케줄을 수정할 수 있는지 확인
 */
export function canEditSchedule(user: AppUser | null, schedule: Schedule, clients: Client[]): boolean {
  if (!user || user.role === "houseCoach" || user.role === "worker") return false;

  const client = clients.find((c) => c.id === schedule.clientId);
  if (!client) return false;

  // admin/staff: 담당 클라이언트의 스케줄만 수정 가능
  return client.assignedStaffIds?.includes(user.uid!) ?? false;
}

/**
 * 사용자가 특정 클라이언트의 할일을 수정할 수 있는지 확인
 */
export function canEditTodo(user: AppUser | null, todo: Todo, clients: Client[]): boolean {
  if (!user || user.role === "houseCoach" || user.role === "worker") return false;

  if (!todo.clientId) return false;

  const client = clients.find((c) => c.id === todo.clientId);
  if (!client) return false;

  // admin/staff: 담당 클라이언트의 할일만 수정 가능
  return client.assignedStaffIds?.includes(user.uid!) ?? false;
}

/**
 * 사용자의 담당 클라이언트 목록 반환
 */
export function getAssignedClients(user: AppUser | null, clients: Client[]): Client[] {
  if (!user) return [];
  if (user.role === "houseCoach") return clients; // 주거코치는 모든 클라이언트
  if (user.role === "worker" || user.role === "staff" || user.role === "admin") {
    return clients.filter((c) => c.assignedStaffIds?.includes(user.uid!));
  }
  return [];
}

/**
 * 사용자가 특정 클라이언트를 담당하는지 확인
 */
export function isAssignedToClient(user: AppUser | null, clientId: string, clients: Client[]): boolean {
  if (!user) return false;
  if (user.role === "houseCoach") return true;

  const client = clients.find((c) => c.id === clientId);
  if (!client) return false;

  return client.assignedStaffIds?.includes(user.uid!) ?? false;
}

/**
 * 사용자가 worker 역할 기반 스케줄을 조회할 수 있는지 확인
 * (workerId 기반 확인)
 */
export function isWorkerSchedule(user: AppUser | null, schedule: Schedule): boolean {
  if (!user || user.role !== "worker") return false;
  return schedule.workerId === user.uid;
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
 * Staff/Admin이 비담당 클라이언트 데이터를 조회하는지 확인 (읽기만 가능)
 */
export function isReadOnlyClient(user: AppUser | null, clientId: string, clients: Client[]): boolean {
  if (!user || user.role === "worker" || user.role === "houseCoach") return false;

  const client = clients.find((c) => c.id === clientId);
  if (!client) return false;

  // 담당 클라이언트가 아니면 읽기만 가능
  return !client.assignedStaffIds?.includes(user.uid!);
}
