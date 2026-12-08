// src/server/security/rateLimit.ts
// 사용자·스코프별 레이트리밋 — 고정 창(window) 카운터를 `scheduleMutationRateLimits` 문서에 둔다.
import type { Firestore } from "@/server/firebase/firestore";

/** `scheduleMutationRateLimits/{bucketId}` — 고정 창 카운터 1개. 거부는 세지 않는다. */
export interface RateLimitBucket {
  windowStartAt: string;
  attempts: number;
  updatedAt: string;
  /** 사용자 uid, 가입 버킷이면 IP 키. */
  updatedBy: string;
}

/** `scheduleMutationRateLimits/signup-ip-{ipKey}` 같은 무인증 버킷 — TTL 정책 필드를 함께 쓴다(운영자가 켜야 지워진다). */
export interface ExpiringRateLimitBucket extends RateLimitBucket {
  expireAt: Date;
}

const SCHEDULE_MUTATION_RATE_LIMIT_WINDOW_MS = 60_000;
const SCHEDULE_MUTATION_RATE_LIMIT_MAX_ATTEMPTS = 30;

interface ScheduleMutationRateLimitState {
  windowStartAt?: unknown;
  attempts?: unknown;
}

interface ScheduleMutationRateLimitNextState {
  windowStartAt: string;
  attempts: number;
}

/**
 * 창 카운터 한 번 소비 — 저장된 상태와 지금 시각으로 다음 상태를 만든다(순수 함수, 문서 쓰기는 호출 측).
 * 창이 지났거나 상태가 깨져 있으면 새 창을 연다. 한도에 닿으면 `schedule-rate-limit-exceeded`를 던진다.
 * 서버만 쓰는 판정이라 `domain/schedule/scheduleMutation.ts`에서 옮겼다(B1-004).
 */
export function consumeScheduleMutationRateLimit(
  state: ScheduleMutationRateLimitState | undefined,
  nowIso: string,
  options?: { maxAttempts?: number; windowMs?: number },
): ScheduleMutationRateLimitNextState {
  const maxAttempts = options?.maxAttempts ?? SCHEDULE_MUTATION_RATE_LIMIT_MAX_ATTEMPTS;
  const windowMs = options?.windowMs ?? SCHEDULE_MUTATION_RATE_LIMIT_WINDOW_MS;
  const nowMs = Date.parse(nowIso);
  const windowStartAt = typeof state?.windowStartAt === "string" ? state.windowStartAt : undefined;
  const windowStartMs = windowStartAt ? Date.parse(windowStartAt) : Number.NaN;
  const attempts = typeof state?.attempts === "number" && Number.isFinite(state.attempts)
    ? state.attempts
    : 0;

  if (!Number.isFinite(nowMs) || !windowStartAt || !Number.isFinite(windowStartMs) || nowMs - windowStartMs >= windowMs) {
    return { windowStartAt: nowIso, attempts: 1 };
  }
  if (attempts >= maxAttempts) {
    throw new Error("schedule-rate-limit-exceeded");
  }
  return { windowStartAt, attempts: attempts + 1 };
}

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
    } satisfies RateLimitBucket, { merge: true });
  });
}

/**
 * 스코프별 사용자 레이트리밋. 비밀번호 변경/초기화·계정 생성·데이터 리셋처럼
 * 남용에 민감한 엔드포인트에 개별 한도를 건다. 초과 시 `rate-limit-exceeded`(429).
 * 문서 ID는 `${scope}-${uid}` — 근무 뮤테이션(uid 단독 문서)과 같은 컬렉션을 공유한다.
 * `expireAfterMs`를 주면 `expireAt`(TTL 정책 필드)을 함께 쓴다 — IP처럼 키가 끝없이 늘어나는
 * 무인증 버킷이 쌓이지 않게 하려는 것이다. 창보다 길게 줘야 진행 중인 창이 지워지지 않는다.
 */
export async function consumeScopedRateLimit(
  db: Firestore,
  scope: string,
  uid: string,
  now: string,
  options: { maxAttempts: number; windowMs?: number; expireAfterMs?: number },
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
    const bucket: RateLimitBucket = { ...nextState, updatedAt: now, updatedBy: uid };
    transaction.set(ref, options.expireAfterMs === undefined
      ? bucket
      : { ...bucket, expireAt: new Date(Date.parse(now) + options.expireAfterMs) } satisfies ExpiringRateLimitBucket,
    { merge: true });
  });
}
