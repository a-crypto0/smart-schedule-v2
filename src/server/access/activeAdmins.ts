// src/server/access/activeAdmins.ts
// 마지막 활성 관리자 보호(B5-015 · A3-016) — 계정 사용 중지(`/api/admin/users/[uid]/active`)와 관리자 역할 빼기
// (`/api/admin/users/[uid]`)가 대상 문서를 쓰는 **같은 트랜잭션**에서 남은 활성 관리자를 센다.
//
// 따로 읽은 수로 판정하면 두 관리자가 서로를 거의 동시에 끌 때 둘 다 "한 명 남는다"고 보고 통과해 활성 관리자가 0명이 된다
// (그러면 최초 설정도 409라 콘솔로만 복구한다). 트랜잭션은 읽은 문서가 커밋 전에 바뀌면 한쪽을 다시 돌리고, 다시 돈 쪽은 이미 꺼진
// 상대를 보고 막힌다 — 그래서 관리자 문서를 이 트랜잭션에서 읽는다. 본인 사용 중지·본인 관리자 역할 빼기는 라우트가 읽기 전에 막으므로
// (행위자는 활성 관리자다) 여기서 막히는 것은 사실상 그런 동시 요청뿐이다.
// 읽기: 관리자 역할을 가진 문서 — `roles` array-contains와 옛 문서의 `role ==`(단일 필드 색인만, 복합 색인 없음). 관리자는 몇 명이다.
import type { DocumentData, Firestore, Transaction } from "@/server/firebase/firestore";
import { isActiveAdmin } from "@/domain/access/roles";

/** `uid`가 아닌 활성 관리자가 있는가 — 트랜잭션 안에서 읽는다(파일 머리). */
async function hasOtherActiveAdmin(transaction: Transaction, db: Firestore, uid: string): Promise<boolean> {
  const users = db.collection("users");
  const byRoles = await transaction.get(users.where("roles", "array-contains", "admin"));
  const byLegacyRole = await transaction.get(users.where("role", "==", "admin"));
  return [...byRoles.docs, ...byLegacyRole.docs].some((doc) => doc.id !== uid && isActiveAdmin(doc.data()));
}

/**
 * 이 변경(`before` → `after`)으로 `uid`가 활성 관리자에서 빠지면 다른 활성 관리자가 남아야 한다 — 없으면 `cannot-remove-last-admin`.
 * 빠지지 않는 변경(관리자가 아니었거나 여전히 활성 관리자)은 아무것도 읽지 않는다. 대상 문서는 호출부가 같은 트랜잭션에서 읽은 것이어야 한다.
 */
export async function assertKeepsActiveAdmin(
  transaction: Transaction,
  db: Firestore,
  uid: string,
  before: DocumentData,
  after: DocumentData,
): Promise<void> {
  if (!isActiveAdmin(before) || isActiveAdmin(after)) return;
  if (!(await hasOtherActiveAdmin(transaction, db, uid))) throw new Error("cannot-remove-last-admin");
}
