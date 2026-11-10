// src/services/settings.service.ts
import {
  collection,
  doc,
  getCountFromServer,
  limit,
  onSnapshot, query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import { canReadAllClients, hasRole, isCoachOnlyUser, readsAsWorkerOnly } from "@/domain/access/roles";
import { mergeClientSources } from "@/domain/access/permissions";
import { chunkForInQuery } from "@/domain/shared/inQueryChunk";
import {
  DIRECTORIES_COLLECTION,
  WORKER_DIRECTORY_DOC_ID,
  isCompleteWorkerDirectory,
  workerDirectoryToWorkers,
} from "@/domain/access/workerDirectory";
import {
  CLIENT_DIRECTORY_DOC_ID,
  clientDirectoryToNamedClients,
  isCompleteClientDirectory,
} from "@/domain/access/clientDirectory";
import { requestDerivedDocRebuild } from "./directory.service";
import { subscribeAssignedClients } from "./assigned-clients.service";
import type { Client, Worker, AppUser, UserRole } from "@/types";
import { getRequiredIdToken } from "./api-client";
import { notifySubscriptionError } from "@/utils/subscriptionError";

export function subscribeClients(cb: (clients: Client[]) => void, onError?: (error: unknown) => void): Unsubscribe {
  const q = query(collection(db, COLLECTIONS.CLIENTS), where("isActive", "==", true));
  return onSnapshot(q,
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
  return onSnapshot(q,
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
    return onSnapshot(assignedQuery,
      (snap) => cb(mergeClientSources([mapClients(snap)])),
      fail,
    );
  }

  // ⚠️ `in`은 chunkForInQuery(10개씩)를 거친다. MAX_TEAMS(30)가 Firestore 한도와 정확히
  // 같아 여유가 0이었고, 저장소에서 이 쿼리만 헬퍼를 건너뛰고 있었다.
  const queries = [
    assignedQuery,
    ...chunkForInQuery(teams).map((chunk) => query(
      collection(db, COLLECTIONS.CLIENTS),
      where("team", "in", chunk),
      where("isActive", "==", true),
    )),
  ];

  const sources: Client[][] = queries.map(() => []);
  const unsubscribes = queries.map((q, index) => onSnapshot(q,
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

  const unsubscribe = onSnapshot(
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

async function requestJson(path: string, init: RequestInit): Promise<Response> {
  const idToken = await getRequiredIdToken();
  return fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
      ...init.headers,
    },
  });
}

async function assertOk(response: Response, fallback: string): Promise<void> {
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || fallback);
  }
}

export async function saveClient(
  data: Partial<Client>,
  id?: string,
  options?: { deleteFields?: string[] },
): Promise<void> {
  const response = await requestJson("/api/clients", {
    method: "POST",
    body: JSON.stringify({
      items: [{
        ...(id && { id }),
        data,
        ...(options?.deleteFields?.length && { deleteFields: options.deleteFields }),
      }],
    }),
  });
  await assertOk(response, "Failed to save client");
}

export async function saveClientsBatch(items: Array<{ data: Partial<Client>; id?: string }>): Promise<void> {
  const response = await requestJson("/api/clients", {
    method: "POST",
    body: JSON.stringify({ items }),
  });
  await assertOk(response, "Failed to save clients");
}

export async function deleteClient(id: string): Promise<void> {
  const response = await requestJson("/api/clients", {
    method: "DELETE",
    body: JSON.stringify({ ids: [id] }),
  });
  await assertOk(response, "Failed to delete client");
}

// 완전 삭제 — 서버에서 근무/할일/패턴 이력이 없을 때만 허용(없으면 client-has-records)
export async function hardDeleteClient(id: string): Promise<void> {
  const response = await requestJson("/api/clients", {
    method: "DELETE",
    body: JSON.stringify({ ids: [id], mode: "hard" }),
  });
  await assertOk(response, "Failed to delete client");
}

// 활성 지원인력 + 코치 (겸직 포함 — roles 배열 기준). 요약 문서가 없을 때의 폴백 경로다 — **admin 전용**.
// rules가 users 목록 조회를 admin에게만 연다(B5-003). 다른 역할이 걸면 쿼리 전체가 거부된다.
function subscribeWorkersFromUsers(cb: (workers: Worker[]) => void): Unsubscribe {
  const q = query(
    collection(db, COLLECTIONS.USERS),
    where("roles", "array-contains-any", ["worker", "coach"]),
    where("isActive", "==", true)
  );
  return onSnapshot(q,
    (snap) => { cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Worker))); },
    (err) => notifySubscriptionError("subscribeWorkers", err)
  );
}

/**
 * 활성 지원인력 + 주거코치 디렉터리 — **요약 문서 1건**으로 읽는다.
 *
 * 예전에는 users를 낱개로 읽어 ≈150건이었다. 전 센터 뷰어에게 내용이 똑같은 목록이라
 * 인원수만큼 곱해졌다. 요약은 `/api/admin/*` 쓰기와 같은 batch에서 갱신되는 파생본이고,
 * 화면이 쓰는 필드만 담아 무관한 인력의 loginId·email이 더 이상 나가지 않는다.
 *
 * 요약이 아직 없거나 **조각이면**(증분 갱신이 merge로 만들어낸 부분 문서) 서버에 재생성을 요청한다 —
 * 재생성이 끝나면 이 구독이 다시 발화해 목록이 채워진다. `usersFallback`(admin만)이면 그동안과
 * 읽기 실패 때 users 쿼리로 폴백한다. 다른 역할은 users를 읽을 수 없어(B5-003) 기다린다 —
 * 그동안 콜백을 부르지 않는다(조각을 전체로 믿지 않는다).
 */
export function subscribeWorkers(
  cb: (workers: Worker[]) => void,
  options: { usersFallback?: boolean } = {},
): Unsubscribe {
  let fallback: Unsubscribe | null = null;
  const startFallback = () => {
    if (options.usersFallback) fallback ??= subscribeWorkersFromUsers(cb);
  };
  const stopFallback = () => { fallback?.(); fallback = null; };

  const unsubscribe = onSnapshot(
    doc(db, DIRECTORIES_COLLECTION, WORKER_DIRECTORY_DOC_ID),
    (snap) => {
      // 없을 때뿐 아니라 **조각일 때**도 채택하지 않는다. 서버 증분 갱신은 merge라 문서를
      // 만들어버리므로, 표시가 없으면 "한 명만 담긴 조각"이라는 뜻이다 — 그걸 전체로 믿으면
      // 근무 모달의 지원인력 목록이 비어 배정 자체가 막힌다.
      if (!isCompleteWorkerDirectory(snap.data())) {
        startFallback();
        requestDerivedDocRebuild();
        return;
      }
      stopFallback();
      cb(workerDirectoryToWorkers(snap.data()));
    },
    (err) => {
      // ⚠️ 여기서는 재생성을 요청하지 않는다 — rules 미배포/오프라인은 재생성으로 고쳐지지 않는다.
      // admin이 아니면 폴백도 없다 — 안내 토스트가 이 실패를 알린다.
      notifySubscriptionError("subscribeWorkerDirectory", err);
      startFallback();
    },
  );

  return () => {
    unsubscribe();
    stopFallback();
  };
}

// 활성 사회복지사 + 지원인력 + 관리자 (admin 전용 디렉터리, 겸직 포함)
export function subscribeStaffAndWorkers(cb: (users: AppUser[]) => void): Unsubscribe {
  const q = query(
    collection(db, COLLECTIONS.USERS),
    where("roles", "array-contains-any", ["staff", "worker", "admin"]),
    where("isActive", "==", true)
  );
  return onSnapshot(q,
    (snap) => {
      // 대상자 담당자 체크박스 목록에 그대로 쓰인다 — 이름 순으로 정렬해 찾기 쉽게 한다.
      cb(snap.docs
        .map((d) => ({ ...d.data(), uid: d.id } as AppUser))
        .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "", "ko")));
    },
    (err) => notifySubscriptionError("subscribeStaffAndWorkers", err)
  );
}

/**
 * 관리자 + 사회복지사 (비활성 포함) — 근태 화면의 담당자 선택 목록용.
 *
 * 예전에는 `subscribeAllUsers`로 130건을 읽어 30건만 걸러 썼다. 비활성도 보여주는
 * 토글이 있어 `isActive` 조건은 걸지 않는다(단일 `array-contains-any`라 복합 인덱스 불필요).
 * 다른 역할 기반 구독과 같이 `roles` 배열을 기준으로 한다 —
 * 모든 user 문서에 `roles`가 있어야 한다(rules의 `rolesOf()`도 같은 전제).
 */
export function subscribeAdminAndStaffUsers(cb: (users: AppUser[]) => void): Unsubscribe {
  const q = query(collection(db, COLLECTIONS.USERS), where("roles", "array-contains-any", ["admin", "staff"]));
  return onSnapshot(q,
    (snap) => { cb(snap.docs.map((d) => ({ ...d.data(), uid: d.id } as AppUser))); },
    (err) => notifySubscriptionError("subscribeAdminAndStaffUsers", err),
  );
}

export function subscribeAllUsers(cb: (users: AppUser[]) => void): Unsubscribe {
  const q = query(collection(db, COLLECTIONS.USERS), orderBy("name"));
  return onSnapshot(q,
    (snap) => { cb(snap.docs.map((d) => ({ ...d.data(), uid: d.id } as AppUser))); },
    (err) => notifySubscriptionError("subscribeAllUsers", err)
  );
}

/**
 * 계정 수(전체·활성)만 센다 — **문서를 읽지 않는다**.
 *
 * 집계 쿼리는 결과 문서 1,000건당 1회 읽기로 과금되므로 130건 구독이 2회 읽기가 된다.
 * 개요 카드처럼 숫자만 필요한 곳에 쓴다(목록이 필요하면 구독 함수를 쓸 것).
 * admin 전용 — firestore.rules의 `users` list는 admin에게만 전체를 허용한다.
 */
export async function countUsers(): Promise<{ total: number; active: number }> {
  const users = collection(db, COLLECTIONS.USERS);
  const [total, active] = await Promise.all([
    getCountFromServer(users),
    getCountFromServer(query(users, where("isActive", "==", true))),
  ]);
  return { total: total.data().count, active: active.data().count };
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

/** 가입 승인 대기 카드가 이름을 보여 주는 인원. */
export const PENDING_APPROVAL_PREVIEW_SIZE = 3;

export interface PendingApprovalSummary {
  /** 대기 인원 수 */
  count: number;
  /** 앞 몇 명(`PENDING_APPROVAL_PREVIEW_SIZE`) — 이름을 보여 주는 데 쓴다. */
  preview: AppUser[];
}

/**
 * 가입 승인 대기 — **앞 몇 명 + 인원 수**만 듣는다(A6-022).
 *
 * 홈 카드와 관리 개요는 대기 인원 수와 앞 3명 이름만 쓰는데, 대기 문서 전부를 limit 없이 구독했다 — 가입이
 * 몰리면 관리자 화면 진입마다 대기 인원만큼 읽혔다(서버 대기 상한 30이 지금 그 위를 막는다). 이제 문서는
 * `limit(4)`(앞 3명 + "더 있는가")만 듣고, 4명 이상일 때만 집계 쿼리로 인원을 센다(1,000건당 읽기 1).
 * 읽기: 진입 ≤4(+1), 대기가 바뀌어 앞 4명이 달라질 때마다 그 변경분(+1).
 * ⚠️ 4명 이상일 때 앞 4명 밖에서만 생긴 변경(그 뒤 순서의 신청·승인)은 화면을 다시 열 때 반영된다 — 승인은
 * 계정 화면에서 하므로 홈으로 돌아오면 새로 센다.
 */
export function subscribePendingApprovalSummary(cb: (summary: PendingApprovalSummary) => void): Unsubscribe {
  const pending = query(collection(db, COLLECTIONS.USERS), where("approvalStatus", "==", "pending"));
  let latest = 0;
  let closed = false;
  const unsubscribe = onSnapshot(query(pending, limit(PENDING_APPROVAL_PREVIEW_SIZE + 1)),
    (snap) => {
      const users = snap.docs.map((d) => ({ ...d.data(), uid: d.id } as AppUser));
      const preview = users.slice(0, PENDING_APPROVAL_PREVIEW_SIZE);
      const ticket = ++latest;
      if (users.length <= PENDING_APPROVAL_PREVIEW_SIZE) {
        cb({ count: users.length, preview });
        return;
      }
      getCountFromServer(pending)
        .then((result) => {
          // 늦게 온 옛 집계가 새 스냅샷의 값을 덮지 않게 한다.
          if (!closed && ticket === latest) cb({ count: Math.max(result.data().count, users.length), preview });
        })
        .catch((err) => {
          console.error("가입 승인 대기 인원을 세지 못했습니다:", err);
          // 세지 못해도 "4명 이상"은 안다 — 카드를 감추지 않는다.
          if (!closed && ticket === latest) cb({ count: users.length, preview });
        });
    },
    (err) => notifySubscriptionError("subscribePendingApprovalSummary", err),
  );
  return () => {
    closed = true;
    unsubscribe();
  };
}

export async function createAccount(
  loginId: string,
  password: string,
  name: string,
  roles: UserRole[],
  profile?: { organizations?: string[]; memo?: string },
): Promise<void> {
  const idToken = await getRequiredIdToken();
  const response = await fetch("/api/admin/accounts", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ loginId, password, name, roles, ...profile }),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || "Failed to create account");
  }
}

export async function updateAccount(
  uid: string,
  data: { name?: string; roles?: UserRole[]; teams?: string[]; organizations?: string[]; memo?: string },
): Promise<void> {
  const idToken = await getRequiredIdToken();
  const response = await fetch(`/api/admin/users/${uid}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Failed to update account");
  }
}

export async function changeOwnPassword(newPassword: string): Promise<void> {
  const idToken = await getRequiredIdToken();
  const response = await fetch("/api/account/password", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ newPassword }),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Failed to change password");
  }
}

// 회원가입 신청 승인/거절 — admin 전용. reject는 Auth 계정과 문서를 삭제한다.
// approve 시 roles를 함께 보내면 승인하면서 역할을 조정한다(생략 시 신청 역할 유지).
export async function resolveSignupRequest(
  uid: string,
  action: "approve" | "reject",
  roles?: UserRole[],
): Promise<void> {
  const response = await requestJson(`/api/admin/users/${uid}/approval`, {
    method: "POST",
    body: JSON.stringify({ action, ...(roles && { roles }) }),
  });
  await assertOk(response, "Failed to resolve signup request");
}

export async function toggleUserActive(uid: string, isActive: boolean): Promise<void> {
  const idToken = await getRequiredIdToken();
  const response = await fetch(`/api/admin/users/${uid}/active`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ isActive }),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || "Failed to update account");
  }
}

export async function resetAccountPassword(uid: string): Promise<string> {
  const idToken = await getRequiredIdToken();
  const response = await fetch("/api/admin/reset-password", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ uid }),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || "Failed to reset password");
  }

  const data = await response.json();
  return data.newPassword;
}

export async function resetApplicationData(confirmText: string): Promise<void> {
  const response = await requestJson("/api/admin/data-reset", {
    method: "POST",
    body: JSON.stringify({ confirmText }),
  });
  await assertOk(response, "data-reset-failed");
}
