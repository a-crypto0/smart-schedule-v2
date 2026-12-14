// src/services/user.service.ts
// 사용자(users) 목록 구독·집계 — 관리자 화면용(rules가 users 목록을 admin에게만 연다, B5-003).
// (예전 `settings.service.ts`에서 사용자 목록만 떼어 냈다 — B1-002.)
import {
  collection,
  getCountFromServer,
  limit,
  query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { listenMetered } from "./read-meter";
import { db } from "@/lib/firestore";
import { COLLECTIONS } from "@/constants";
import type { AppUser } from "@/types";
import { notifySubscriptionError } from "@/utils/subscriptionError";

/**
 * 관리자·사회복지사·지원인력 — **사용 중지 계정 포함**(관리자 대상자 화면의 담당자 표시·선택용). 담당 배열에 남은 사용 중지 계정을
 * 이름과 함께 보여 뺄 수 있게 한다(설계 D4-02 ②) — 후보 목록은 화면이 활성만 남긴다. 사용 중지 계정 수만큼 읽기가 는다.
 */
export function subscribeStaffAndWorkers(cb: (users: AppUser[]) => void): Unsubscribe {
  const q = query(
    collection(db, COLLECTIONS.USERS),
    where("roles", "array-contains-any", ["staff", "worker", "admin"]),
  );
  return listenMetered("users.staffAndWorkers", q,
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
  return listenMetered("users.adminAndStaff", q,
    (snap) => { cb(snap.docs.map((d) => ({ ...d.data(), uid: d.id } as AppUser))); },
    (err) => notifySubscriptionError("subscribeAdminAndStaffUsers", err),
  );
}

export function subscribeAllUsers(cb: (users: AppUser[]) => void): Unsubscribe {
  const q = query(collection(db, COLLECTIONS.USERS), orderBy("name"));
  return listenMetered("users.all", q,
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

/** 가입 승인 대기 카드가 이름을 보여 주는 인원. */
const PENDING_APPROVAL_PREVIEW_SIZE = 3;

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
  const unsubscribe = listenMetered("users.pendingApproval", query(pending, limit(PENDING_APPROVAL_PREVIEW_SIZE + 1)),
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
