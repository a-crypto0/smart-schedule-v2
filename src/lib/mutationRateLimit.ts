import type { Firestore } from "firebase-admin/firestore";
import { consumeScheduleMutationRateLimit } from "@/utils/scheduleMutation";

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
