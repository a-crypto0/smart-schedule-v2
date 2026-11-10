// src/services/client-search.service.ts
// 대상자 이름 검색 — 주거코치처럼 **전체 명단을 가질 수 없는 역할**이 대상자를 하나씩 여는 경로.
//
// firestore.rules에서 `clients` 접근을 뺐으므로 브라우저는 원본을 읽지 못한다.
// 서버가 요약 문서 1건에서 필터해 이름·팀만 돌려준다(금액·바우처·한도는 나가지 않는다).
import { getRequiredIdToken } from "./api-client";
import { CLIENT_SEARCH_MIN_QUERY_LENGTH } from "@/domain/access/clientDirectory";

export interface ClientSearchItem {
  id: string;
  name: string;
  team?: string;
}

export async function searchClients(queryText: string): Promise<ClientSearchItem[]> {
  const q = queryText.trim();
  // 서버가 짧은 질의를 빈 결과로 돌려주므로 묻지 않는다(검색 한도도 쓰지 않는다).
  if (q.length < CLIENT_SEARCH_MIN_QUERY_LENGTH) return [];
  const token = await getRequiredIdToken();
  const response = await fetch(`/api/clients/search?q=${encodeURIComponent(q)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`client-search-${response.status}`);
  const body = await response.json();
  return Array.isArray(body.clients) ? body.clients : [];
}
