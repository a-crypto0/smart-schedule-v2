// src/services/client.service.ts
// 대상자 — 역할별 구독(전체·비활성·담당 ∪ 팀·관리자 홈 요약), 쓰기(`/api/clients`), 개요 집계.
// (예전 `settings.service.ts`에서 대상자 책임만 떼어 냈다 — B1-002.)
import {
  collection,
  doc,
  getCountFromServer,
  query, where, Unsubscribe,
} from "firebase/firestore";
import { listenMetered } from "./read-meter";
import { db } from "@/lib/firestore";
import { COLLECTIONS } from "@/constants";
import { canReadAllClients, hasRole, isCoachOnlyUser, readsAsWorkerOnly } from "@/domain/access/roles";
import { mergeClientSources } from "@/domain/access/permissions";
import { DIRECTORIES_COLLECTION } from "@/domain/access/workerDirectory";
import {
  CLIENT_DIRECTORY_DOC_ID,
  clientDirectoryToNamedClients,
  isCompleteClientDirectory,
} from "@/domain/access/clientDirectory";
import { requestDerivedDocRebuild } from "./directory.service";
import { subscribeAssignedClients } from "./assigned-clients.service";
import { chunkForRulesQuery } from "./firestore-chunks";
import type { Client, AppUser } from "@/types";
import { apiSend } from "./api-client";
import { notifySubscriptionError } from "@/utils/subscriptionError";

export function subscribeClients(cb: (clients: Client[]) => void, onError?: (error: unknown) => void): Unsubscribe {
  const q = query(collection(db, COLLECTIONS.CLIENTS), where("isActive", "==", true));
  return listenMetered("clients.active", q,
    (snap) => {
      const clients = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as Client))
        .sort((a, b) => a.name.localeCompare(b.name, "ko"));
      cb(clients);
    },
    (err) => {
      notifySubscriptionError("subscribeClients", err);
      onError?.(err);
    },
  );
}

// 비활성(삭제된) 대상자 — 관리자 복구/완전삭제용
export function subscribeInactiveClients(cb: (clients: Client[]) => void): Unsubscribe {
  const q = query(collection(db, COLLECTIONS.CLIENTS), where("isActive", "==", false));
  return listenMetered("clients.inactive", q,
    (snap) => {
      const clients = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as Client))
        .sort((a, b) => a.name.localeCompare(b.name, "ko"));
      cb(clients);
    },
    (err) => notifySubscriptionError("subscribeInactiveClients", err),
  );
}

/**
 * 전체 조회 권한이 없는 사용자용 스코프 구독 — 사회복지사는 **담당 ∪ 팀**, 지원인력은 담당(서버 요약 — B5-011).
 *
 * ⚠️ 예전에는 팀이 설정돼 있으면 **팀 쿼리 하나만** 걸었다(택일). 그래서 담당이지만 다른
 * 팀인 대상자가 달력에서 통째로 사라졌고, `getValidationClientScope`(저장 전 겹침·한도
 * 조회 범위)에서도 빠졌다 — rules와 `permissions.ts`는 둘 다 합집합인데 여기만 달랐다.
 *
 * Firestore는 `담당 OR 팀`을 한 쿼리로 못 하므로 축마다 구독을 걸고 `mergeClientSources`로
 * 합친다. 스냅샷이 올 때마다 **그 축의 배열만** 갈아끼우고 전체를 다시 합쳐 내보낸다.
 * 한 축이 실패해도 나머지는 보이게 부분 결과를 그대로 내보낸다(아무것도 안 보이는 것보다 낫다).
 */
function subscribeScopedClients(
  user: AppUser,
  cb: (clients: Client[]) => void,
  label: string,
  onError?: (error: unknown) => void,
): Unsubscribe {
  // 지원인력(관리자·사회복지사를 겸하지 않은 — 주거코치 겸직 포함)은 대상자 문서를 직접 읽지 못한다(B5-011).
  // rules가 등급·금액·바우처째 열던 읽기를 닫았으므로 아래 담당 쿼리는 거부된다 — 서버 요약(이름·서비스 이름)을 받는다.
  if (readsAsWorkerOnly(user)) return subscribeAssignedClients(user.uid, cb, onError);

  const fail = (err: unknown) => {
    notifySubscriptionError(label, err);
    onError?.(err);
  };
  const teams = user.teams ?? [];
  const mapClients = (snap: { docs: Array<{ id: string; data: () => unknown }> }): Client[] =>
    snap.docs.map((d) => ({ id: d.id, ...(d.data() as object) } as Client));

  const assignedQuery = query(
    collection(db, COLLECTIONS.CLIENTS),
    where("assignedStaffIds", "array-contains", user.uid),
    where("isActive", "==", true),
  );

  // 팀이 없으면 축이 하나뿐이다 — 리스너를 괜히 늘리지 않는다.
  if (!hasRole(user, "staff") || teams.length === 0) {
    return listenMetered("clients.assigned", assignedQuery,
      (snap) => cb(mergeClientSources([mapClients(snap)])),
      fail,
    );
  }

  // ⚠️ `in`은 브라우저 청크 헬퍼(chunkForRulesQuery — 9개씩)를 거친다. MAX_TEAMS(30)가 Firestore 한도와 정확히
  // 같아 여유가 0이었고, 저장소에서 이 쿼리만 헬퍼를 건너뛰고 있었다. 팀 rules는 값마다 get하지 않지만
  // 브라우저 `in`은 한 헬퍼로 모은다(구조 테스트).
  const queries = [
    assignedQuery,
    ...chunkForRulesQuery(teams).map((chunk) => query(
      collection(db, COLLECTIONS.CLIENTS),
      where("team", "in", chunk),
      where("isActive", "==", true),
    )),
  ];

  const sources: Client[][] = queries.map(() => []);
  const unsubscribes = queries.map((q, index) => listenMetered(index === 0 ? "clients.assigned" : "clients.team", q,
    (snap) => {
      sources[index] = mapClients(snap);
      cb(mergeClientSources(sources));
    },
    fail,
  ));
  return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
}

export function subscribeClientsForUser(user: AppUser | null, cb: (clients: Client[]) => void): Unsubscribe {
  if (!user) {
    cb([]);
    return () => {};
  }
  // ⚠️ 주거코치는 대상자를 **구독하지 않는다.** 전체 명단을 갖지 못하게 하려고 rules에서
  // clients 접근을 뺐고, 화면은 `/api/clients/search`로 하나씩 열어 쓴다.
  if (isCoachOnlyUser(user)) {
    cb([]);
    return () => {};
  }
  // admin은 전체. 사회복지사는 팀(설정 시)·담당, 지원인력은 담당만.
  if (!canReadAllClients(user)) {
    return subscribeScopedClients(user, cb, "subscribeClientsForUser");
  }
  return subscribeClients(cb);
}

/**
 * 관리자 홈의 활성 대상자 — **이름·팀 요약 1건**(`directories/clients`)으로 읽는다(A6-084).
 *
 * 관리자 홈은 대상자를 검색 상자·이름 보정·오늘 근무를 활성 대상자로 거르는 데에만 쓴다(카드·금액을 그리지
 * 않는다). 그런데 대상자 문서 전체(≈150건)를 구독해 진입마다 그만큼 읽었다. 요약은 `/api/clients`가 원본과
 * 같은 transaction에서 갱신하고 rules가 관리자에게만 연다(관리자는 원본을 어차피 다 읽는다). 받은 항목에는
 * **이름·팀만** 있다 — 담당·한도가 필요한 화면은 이 함수를 쓰지 말 것.
 *
 * 요약이 없거나 조각이면 재생성을 요청하고 그동안 원본 구독으로 대신한다(`subscribeWorkers`와 같은 방식).
 * 읽기가 거부되면(rules가 아직 배포되지 않은 동안) 알리지 않고 원본 구독으로 대신한다 — 예상된 실패이고
 * 화면은 같다. 원본 구독마저 실패하면 그쪽이 알리고 `onError`를 부른다.
 */
function subscribeClientDirectoryForAdmin(
  cb: (clients: Client[]) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  let fallback: Unsubscribe | null = null;
  const startFallback = () => { fallback ??= subscribeClients(cb, onError); };
  const stopFallback = () => { fallback?.(); fallback = null; };

  const unsubscribe = listenMetered("directories.clients",
    doc(db, DIRECTORIES_COLLECTION, CLIENT_DIRECTORY_DOC_ID),
    (snap) => {
      // 조각(증분 갱신이 merge로 만든 부분 문서)을 전체로 믿으면 검색에서 대상자가 빠지고 오늘 근무가 사라진다.
      if (!isCompleteClientDirectory(snap.data())) {
        startFallback();
        requestDerivedDocRebuild();
        return;
      }
      stopFallback();
      cb(clientDirectoryToNamedClients(snap.data()) as Client[]);
    },
    (err) => {
      console.warn("관리자 대상자 요약을 읽지 못해 원본 구독으로 대신합니다:", err);
      startFallback();
    },
  );

  return () => {
    unsubscribe();
    stopFallback();
  };
}

/** 홈 대상자 구독. `onError`는 구독이 거부·실패했을 때 — 화면이 로딩을 풀고 안내하게 한다. */
export function subscribeDashboardClientsForUser(
  user: AppUser | null,
  cb: (clients: Client[]) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  if (!user) {
    cb([]);
    return () => {};
  }
  // 주거코치 대시보드는 대상자 카드를 그리지 않는다(달력에서 검색으로만 연다).
  if (isCoachOnlyUser(user)) {
    cb([]);
    return () => {};
  }
  // 전체 조회 권한(admin)이 없으면 스코프 제한 — 사회복지사는 팀(설정 시)·담당, 지원인력은 담당.
  if (!canReadAllClients(user)) {
    return subscribeScopedClients(user, cb, "subscribeDashboardClientsForUser", onError);
  }
  // 관리자 홈은 이름만 쓴다 — 원본 ≈150건 대신 요약 1건(위 함수 설명).
  return subscribeClientDirectoryForAdmin(cb, onError);
}

export async function saveClient(
  data: Partial<Client>,
  id?: string,
  options?: { deleteFields?: string[] },
): Promise<void> {
  await apiSend("/api/clients", {
    method: "POST",
    json: {
      items: [{
        ...(id && { id }),
        data,
        ...(options?.deleteFields?.length && { deleteFields: options.deleteFields }),
      }],
    },
    fallback: "Failed to save client",
  });
}

export async function saveClientsBatch(items: Array<{ data: Partial<Client>; id?: string }>): Promise<void> {
  await apiSend("/api/clients", { method: "POST", json: { items }, fallback: "Failed to save clients" });
}

export async function deleteClient(id: string): Promise<void> {
  await apiSend("/api/clients", { method: "DELETE", json: { ids: [id] }, fallback: "Failed to delete client" });
}

// 완전 삭제 — 서버에서 근무/할일/패턴 이력이 없을 때만 허용(없으면 client-has-records)
export async function hardDeleteClient(id: string): Promise<void> {
  await apiSend("/api/clients", { method: "DELETE", json: { ids: [id], mode: "hard" }, fallback: "Failed to delete client" });
}

/**
 * 대상자 수(활성·담당 없는 활성)만 센다 — **문서를 읽지 않는다**(관리 개요 카드, A6-052).
 *
 * 개요는 대상자 수와 "담당 인력이 없는 대상자" 수만 쓰는데 활성 대상자 전체(≈150건)를 구독했다.
 * 집계 쿼리는 결과 1,000건당 1회 읽기라 둘을 합쳐 읽기 2건이다. 두 쿼리 모두 등호 조건뿐이라 복합 인덱스가
 * 필요 없다. ⚠️ `assignedStaffIds == []`는 필드가 아예 없는 문서를 세지 못한다 — `/api/clients`가 만들 때 늘 `[]`를
 * 넣고 지우는 길이 없어(`CLIENT_DELETE_FIELDS`에 없음) 서버 경계로 만든 문서에는 늘 있다.
 * admin 전용 — 집계도 목록 조회와 같은 rules를 탄다.
 */
export async function countClients(): Promise<{ active: number; unassigned: number }> {
  const active = query(collection(db, COLLECTIONS.CLIENTS), where("isActive", "==", true));
  const [all, unassigned] = await Promise.all([
    getCountFromServer(active),
    getCountFromServer(query(active, where("assignedStaffIds", "==", []))),
  ]);
  return { active: all.data().count, unassigned: unassigned.data().count };
}
