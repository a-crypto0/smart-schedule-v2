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
