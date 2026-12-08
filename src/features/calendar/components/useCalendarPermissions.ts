// src/features/calendar/components/useCalendarPermissions.ts
// 근무표 화면의 역할 판정 — 누가 쓰고, 고른 대상자에 쓸 수 있고, 주거코치 근무를 고치고,
// 다른 팀 근무표·지원인력 필터를 쓰는가. 대상자 선택기에 낼 담당·팀·전체 선택 목록도 여기서 만든다.
//
// UnifiedCalendar에서 분리(동작 불변). 판정 자체는 domain/access(roles·permissions)가 정본이고
// 여기서는 화면이 쓰는 이름으로 모을 뿐이다. 지원인력 전용 여부(isWorkerOnly)는 뷰 설정이
// 데이터 구독보다 먼저 알아야 해서 호출부가 계산해 넘긴다.
"use client";
import { useMemo } from "react";
import {
  getAssignableClients, getCalendarSelectAllClientIds, getClientsAssignedTo, isAssignedToClient,
} from "@/domain/access/permissions";
import { canEditScheduling, hasAnyRole, hasRole, isCenterViewer, isCoachOnlyUser } from "@/domain/access/roles";
import { buildTeamGroups } from "@/features/calendar/components/helpers/teamGroups";
import type { AppUser, Client } from "@/types";

export function useCalendarPermissions({
  user, clients, selectedClientIds, isWorkerOnly,
}: {
  user: AppUser | null;
  clients: Client[];
  selectedClientIds: string[];
  /** 전체 조회 권한이 없는 순수 지원인력(본인 근무만 표시) */
  isWorkerOnly: boolean;
}) {
  const canWrite = canEditScheduling(user);
  const canViewCenterWideTodos = hasAnyRole(user, ["admin", "staff"]); // 주거코치는 할일을 보지 않는다
  // 고른 대상자 전원을 담당해야 쓸 수 있다(관리자는 늘 가능 — 대상자를 고르기 전에도).
  const canWriteSelectedClient = !!canWrite && (
    hasRole(user, "admin")
    || (selectedClientIds.length > 0 && selectedClientIds.every((id) => isAssignedToClient(user, id, clients)))
  );
  // 주거코치 근무표는 관리자 전용이다. 사회복지사·지원인력은 달력에서 조회만 가능하다.
  const canEditCoach = canWriteSelectedClient && hasRole(user, "admin");
  // 다른 팀 지원인력의 한 달 근무(읽기 전용)는 사회복지사만 연다.
  const canOpenWorkerSchedule = hasRole(user, "staff");
  const canFilterWorkers = isCenterViewer(user);
  // 본인이 담당하는 대상자(역할 무관 — 새로 넣을 대상자 getAssignableClients와 다르다) — 이름 버튼으로 바로 고르기 위한 목록
  const myClients = useMemo(() => getClientsAssignedTo(user, clients), [clients, user]);
  // 팀 단위 열람 — 로드된 대상자에서 팀별로 묶는다(사회복지사는 본인 팀, 관리자는 전체 팀).
  const teamGroups = useMemo(() => buildTeamGroups(clients), [clients]);
  const selectAllClientIds = useMemo(
    () => getCalendarSelectAllClientIds(user, clients),
    [clients, user],
  );
  // 사회복지사의 "전체"는 담당 대상자 전체다 — 단추 이름도 그렇게 말한다.
  const isStaffSelectAll = hasRole(user, "staff") && !hasRole(user, "admin");
  // 담당 대상자가 있고 전체 조회 UI가 있는 사용자(주로 사회복지사)에게만 노출
  const showMyClientsButtons = !isWorkerOnly && myClients.length > 0;
  // 파일에서 가져오기(CSV)로 근무를 넣을 수 있는 대상자
  const importClients = getAssignableClients(user, clients);
  // 필터 막대의 레이어 토글은 읽을 수 있는 것만(E63) — 할 일은 주거코치 전용이 못 읽고, 주거코치 근무는
  // 센터를 보는 역할(관리자·사회복지사·주거코치)만 구독한다. 지원인력 전용은 지원인력 필터·바우처 축도 없다.
  const filterBarAccess = { isWorkerOnly, showTodoLayer: !isCoachOnlyUser(user), showCoachLayer: isCenterViewer(user) };

  return {
    canWrite, canViewCenterWideTodos, canWriteSelectedClient, canEditCoach, canOpenWorkerSchedule, canFilterWorkers,
    myClients, showMyClientsButtons, teamGroups, selectAllClientIds, isStaffSelectAll, importClients, filterBarAccess,
  };
}

export type CalendarPermissions = ReturnType<typeof useCalendarPermissions>;
