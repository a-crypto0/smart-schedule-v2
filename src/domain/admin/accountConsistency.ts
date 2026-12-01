// src/domain/admin/accountConsistency.ts
interface AuthAccountState {
  uid: string;
  disabled: boolean;
  displayName?: string;
}

interface FirestoreAccountState {
  uid: string;
  isActive?: boolean;
  name?: string;
}

type AccountConsistencyIssue =
  | { kind: "missing-firestore"; uid: string }
  | { kind: "missing-auth"; uid: string }
  | { kind: "active-mismatch"; uid: string }
  | { kind: "name-mismatch"; uid: string };

export function findAccountConsistencyIssues(
  authAccounts: AuthAccountState[],
  firestoreAccounts: FirestoreAccountState[],
): AccountConsistencyIssue[] {
  const authByUid = new Map(authAccounts.map((account) => [account.uid, account]));
  const firestoreByUid = new Map(firestoreAccounts.map((account) => [account.uid, account]));
  const issues: AccountConsistencyIssue[] = [];

  for (const auth of authAccounts) {
    const firestore = firestoreByUid.get(auth.uid);
    if (!firestore) {
      issues.push({ kind: "missing-firestore", uid: auth.uid });
      continue;
    }
    if (typeof firestore.isActive === "boolean" && auth.disabled === firestore.isActive) {
      issues.push({ kind: "active-mismatch", uid: auth.uid });
    }
    if (auth.displayName && firestore.name && auth.displayName !== firestore.name) {
      issues.push({ kind: "name-mismatch", uid: auth.uid });
    }
  }
  for (const firestore of firestoreAccounts) {
    if (!authByUid.has(firestore.uid)) issues.push({ kind: "missing-auth", uid: firestore.uid });
  }
  return issues;
}

/** 한 저장소 쓰기가 실패하면 앞서 성공한 저장소 변경을 되돌리고 안전한 오류만 외부에 노출한다. */
export async function compensateAccountMutation(
  originalError: unknown,
  compensate: () => Promise<unknown>,
): Promise<never> {
  try {
    await compensate();
  } catch (compensationError) {
    console.error("Account mutation compensation failed", { originalError, compensationError });
    throw new Error("account-consistency-repair-required");
  }
  console.error("Account mutation failed and was compensated", originalError);
  throw new Error("account-mutation-failed");
}

/**
 * 먼저 바꾼 저장소(Auth)를 되돌린다 — 뒤의 Firestore 트랜잭션이 실패했을 때. `refusals`에 든 코드(트랜잭션 안의 판정이 막은 것 —
 * 예: 마지막 활성 관리자 `cannot-remove-last-admin`)는 되돌린 뒤 **그 코드 그대로** 알린다. 그 밖의 실패는
 * `compensateAccountMutation`처럼 `account-mutation-failed`다. 되돌리기마저 실패하면 어느 쪽이든 `account-consistency-repair-required`.
 */
export async function revertAccountMutation(
  error: unknown,
  compensate: () => Promise<unknown>,
  refusals: readonly string[],
): Promise<never> {
  if (!(error instanceof Error) || !refusals.includes(error.message)) return compensateAccountMutation(error, compensate);
  try {
    await compensate();
  } catch (compensationError) {
    console.error("Account mutation compensation failed", { originalError: error, compensationError });
    throw new Error("account-consistency-repair-required");
  }
  throw error;
}
