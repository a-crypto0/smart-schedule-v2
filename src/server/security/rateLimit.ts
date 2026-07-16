import type { Firestore } from "@/server/firebase/firestore";
import { consumeScheduleMutationRateLimit } from "@/domain/schedule/scheduleMutation";

/**
 * 사용자별 뮤테이션 레이트리밋(60초/30회)을 소비한다.
 * `schedules`와 `houseCoachShifts` 쓰기가 같은 사용자 예산을 공유한다 —
 * 한도 초과 시 `schedule-rate-limit-exceeded`를 던진다(HTTP 429 매핑).
 */
export async function consumeMutationRateLimit(db: Firestore, uid: string, now: string): Promise<void> {
  const ref = db.collection("scheduleMutationRateLimits").doc(uid);
  await db.runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    const nextState = consumeScheduleMutationRateLimit(snap.data(), now);
    transaction.set(ref, {
      ...nextState,
      updatedAt: now,
      updatedBy: uid,
    }, { merge: true });
  });
}

/**
 * 스코프별 사용자 레이트리밋. 비밀번호 변경/초기화·계정 생성·데이터 리셋처럼
 * 남용에 민감한 엔드포인트에 개별 한도를 건다. 초과 시 `rate-limit-exceeded`(429).
 * 문서 ID는 `${scope}-${uid}` — 근무 뮤테이션(uid 단독 문서)과 같은 컬렉션을 공유한다.
 */
export async function consumeScopedRateLimit(
  db: Firestore,
  scope: string,
  uid: string,
  now: string,
  options: { maxAttempts: number; windowMs?: number },
): Promise<void> {
  const ref = db.collection("scheduleMutationRateLimits").doc(`${scope}-${uid}`);
  await db.runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    let nextState;
    try {
      nextState = consumeScheduleMutationRateLimit(snap.data(), now, options);
    } catch (error) {
      if (error instanceof Error && error.message === "schedule-rate-limit-exceeded") {
        throw new Error("rate-limit-exceeded");
      }
      throw error;
    }
    transaction.set(ref, {
      ...nextState,
      updatedAt: now,
      updatedBy: uid,
    }, { merge: true });
  });
}
