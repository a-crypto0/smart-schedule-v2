// src/services/assigned-clients.service.ts
// 지원인력의 담당 대상자 — 대상자 문서를 직접 읽지 않고 서버 요약(`/api/clients/mine`)으로 받는다(B5-011).
//
// rules가 지원인력의 `clients` 읽기를 닫았으므로 예전 구독(`assignedStaffIds array-contains uid`)은 쿼리 전체가
// 거부된다. 요약에는 이름·서비스 이름만 있다(등급·금액·한도·바우처 없음 — 화면이 쓰지 않는다).
//
// 실시간이 아니다: 배정은 관리자가 가끔 바꾸고, 지원인력은 대상자를 편집하지 않는다. 화면을 열 때 한 번 받고
// **탭 메모리에 10분** 남겨 홈 ↔ 근무표를 오가도 다시 읽지 않는다(서버 읽기 = 사용자 문서 1 + 담당 대상자 수).
// 창 포커스·탭 복귀로는 다시 받지 않는다(CLAUDE.md 읽기 예산 규칙 4).
import type { Unsubscribe } from "firebase/firestore";
import {
  assignedClientSummaryToClient,
  type AssignedClientSummary,
  type ClientWithServiceNames,
} from "@/domain/client/assignedClientSummary";
import { getRequiredIdToken } from "./api-client";
import { notifySubscriptionError } from "@/utils/subscriptionError";

export const ASSIGNED_CLIENTS_REFRESH_MS = 10 * 60 * 1000;

const cache = new Map<string, { at: number; request: Promise<AssignedClientSummary[]> }>();

export async function fetchAssignedClientSummaries(): Promise<AssignedClientSummary[]> {
  const token = await getRequiredIdToken();
  const response = await fetch("/api/clients/mine", { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error(`assigned-clients-${response.status}`);
  const body = await response.json();
  return Array.isArray(body.clients) ? body.clients : [];
}

/** 같은 사람의 요청은 하나로 묶는다 — 홈과 달력이 동시에 열려도 한 번만 부른다. 실패는 남기지 않는다. */
function loadAssigned(uid: string): Promise<AssignedClientSummary[]> {
  const cached = cache.get(uid);
  if (cached && Date.now() - cached.at < ASSIGNED_CLIENTS_REFRESH_MS) return cached.request;
  const request = fetchAssignedClientSummaries();
  cache.set(uid, { at: Date.now(), request });
  request.catch(() => {
    if (cache.get(uid)?.request === request) cache.delete(uid);
  });
  return request;
}

/** 담당 대상자(요약)를 이름순으로 한 번 넘긴다. `onError`는 실패했을 때 — 화면이 로딩을 풀고 안내하게 한다. */
export function subscribeAssignedClients(
  uid: string,
  cb: (clients: ClientWithServiceNames[]) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  let cancelled = false;
  loadAssigned(uid)
    .then((rows) => {
      if (cancelled) return;
      cb(rows
        .map((row) => assignedClientSummaryToClient(row, uid))
        .sort((a, b) => a.name.localeCompare(b.name, "ko")));
    })
    .catch((error: unknown) => {
      if (cancelled) return;
      notifySubscriptionError("subscribeAssignedClients", error);
      onError?.(error);
    });
  return () => { cancelled = true; };
}

/** 테스트 전용 — 탭 메모리 캐시를 비운다. */
export function resetAssignedClientsCacheForTest(): void {
  cache.clear();
}
