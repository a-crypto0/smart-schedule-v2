// src/features/calendar/components/helpers/teamGroups.ts
// 달력 "팀" 필터 줄에 넣을 팀 → 대상자 id 묶음.
//
// 로드된 대상자에서만 만든다 — 사회복지사는 본인 팀, 관리자는 전체 팀이 되는 이유가
// 여기가 아니라 구독 범위(getViewableClients)에 있다는 뜻이다. 팀이 없는 대상자는
// 묶을 축이 없어 빠지고, 팀 이름은 사람이 눈으로 찾는 목록이라 가나다순으로 낸다.
import type { Client } from "@/types";

export interface TeamGroup {
  name: string;
  clientIds: string[];
}

export function buildTeamGroups(clients: Client[]): TeamGroup[] {
  const byTeam = new Map<string, string[]>();
  for (const client of clients) {
    if (!client.team) continue;
    const bucket = byTeam.get(client.team);
    if (bucket) bucket.push(client.id);
    else byTeam.set(client.team, [client.id]);
  }
  return [...byTeam.entries()]
    .sort((a, b) => a[0].localeCompare(b[0], "ko"))
    .map(([name, clientIds]) => ({ name, clientIds }));
}

/**
 * 고른 팀들의 대상자 id 합집합. 팀 순서를 유지하고 중복(한 대상자가 두 팀에 걸릴 일은
 * 없지만 방어적으로)은 제거한다.
 */
export function clientIdsForTeams(teams: TeamGroup[], names: string[]): string[] {
  const wanted = new Set(names);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const team of teams) {
    if (!wanted.has(team.name)) continue;
    for (const id of team.clientIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/**
 * 지금 대상자 선택 상태에서 "통째로 선택된" 팀 이름.
 *
 * 팀은 4번째 필터 축이 아니라 `filterClients`를 읽고 쓰는 **선택기**다 — 체크 상태를
 * 저장하지 않고 여기서 파생하므로, 대상자를 개별로 고르면 팀 체크가 자연히 풀린다
 * (종전 팀 칩 줄의 `active` 판정과 같다). 인쇄·CSV·이달 삭제·시나리오 복제·지난달
 * 복사가 보는 목록이 하나로 유지되는 이유다.
 */
export function fullySelectedTeamNames(teams: TeamGroup[], selectedClientIds: string[]): string[] {
  const selected = new Set(selectedClientIds);
  return teams
    .filter((team) => team.clientIds.length > 0 && team.clientIds.every((id) => selected.has(id)))
    .map((team) => team.name);
}
