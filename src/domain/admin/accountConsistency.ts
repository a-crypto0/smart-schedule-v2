export interface AuthAccountState {
  uid: string;
  disabled: boolean;
  displayName?: string;
}

export interface FirestoreAccountState {
  uid: string;
  isActive?: boolean;
  name?: string;
}

export type AccountConsistencyIssue =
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
