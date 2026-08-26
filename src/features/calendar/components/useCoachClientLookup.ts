// src/features/calendar/components/useCoachClientLookup.ts
// 주거코치가 대상자를 **검색으로 하나씩 여는** 상태.
//
// 주거코치는 대상자 명단을 가질 수 없다(firestore.rules에서 `clients` 접근을 뺐다).
// 그래서 달력의 `clients` 배열을 구독으로 채울 수 없고, 검색해서 고른 것만 쌓아 쓴다 —
// 열어 둔 대상자가 곧 그 사람의 열람 범위다(`getViewableClients`의 coach 분기와 같은 전제).
"use client";
import { useCallback, useState } from "react";
import { searchClients, type ClientSearchItem } from "@/services/client-search.service";
import type { Client } from "@/types";

/** 검색 결과를 달력이 쓰는 Client 모양으로 — 금액·바우처 필드는 애초에 오지 않는다. */
function toClient(item: ClientSearchItem): Client {
  return { id: item.id, name: item.name, isActive: true, ...(item.team ? { team: item.team } : {}) } as Client;
}

export function useCoachClientLookup(enabled: boolean) {
  // 한 번 연 대상자는 남겨 둔다 — 선택을 해제해도 이름이 사라지면 다시 못 고른다.
  const [opened, setOpened] = useState<Client[]>([]);

  const search = useCallback(async (queryText: string) => {
    const found = await searchClients(queryText);
    // 검색 결과를 이름 조회용으로 합쳐 둔다(카드·인쇄 제목이 이름을 찾는다).
    setOpened((prev) => {
      const byId = new Map(prev.map((client) => [client.id, client]));
      for (const item of found) byId.set(item.id, toClient(item));
      return [...byId.values()];
    });
    return found.map((item) => ({ id: item.id, name: item.name }));
  }, []);

  return enabled ? { clients: opened, searchClients: search } : { clients: null, searchClients: undefined };
}
