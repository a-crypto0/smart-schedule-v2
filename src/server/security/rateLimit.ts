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
  /**
   * TTL 정책 필드(운영자가 켜야 지워진다) — 창 끝 + 하루(`rateLimitBucketExpireAt`), 가입 버킷은 쓴 때 + 48시간(설계 D8-06).
   * 이 필드가 생기기 전에 쓴 버킷엔 없다 — 관리 › 데이터 '오래된 기록 정리'가 지운다.
   */
  expireAt: Date;
}

const SCHEDULE_MUTATION_RATE_LIMIT_WINDOW_MS = 60_000;
const SCHEDULE_MUTATION_RATE_LIMIT_MAX_ATTEMPTS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export const RATE_LIMIT_COLLECTION = "scheduleMutationRateLimits";

/**
 * 창이 시작된 지 이만큼 지난 버킷은 창이 끝난 지 하루가 넘었다 — 가장 긴 창(가입 하루 창 `SIGNUP_DAILY_WINDOW_MS`)이 하루라서다.
 * 지워도 다음 요청이 새 창을 열 뿐이라 정리(`src/server/routes/admin/retention.ts`)가 이 기준으로 지운다. 하루보다 긴 창을 만들면 함께 늘린다.
 */
export const RATE_LIMIT_BUCKET_STALE_AFTER_MS = 2 * DAY_MS;

/** 버킷의 만료 시각 — 창 끝 + 하루. 창이 끝나기 전에 지워지지 않고, 끝난 버킷이 영구로 쌓이지 않는다(설계 D8-06). */
export function rateLimitBucketExpireAt(windowStartAt: string, windowMs: number): Date {
  return new Date(Date.parse(windowStartAt) + windowMs + DAY_MS);
}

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
  const ref = db.collection(RATE_LIMIT_COLLECTION).doc(uid);
  await db.runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    const nextState = consumeScheduleMutationRateLimit(snap.data(), now);
    transaction.set(ref, {
      ...nextState,
      updatedAt: now,
      updatedBy: uid,
      expireAt: rateLimitBucketExpireAt(nextState.windowStartAt, SCHEDULE_MUTATION_RATE_LIMIT_WINDOW_MS),
    } satisfies RateLimitBucket, { merge: true });
  });
}

/**
 * 스코프별 사용자 레이트리밋. 비밀번호 변경/초기화·계정 생성·데이터 리셋처럼
 * 남용에 민감한 엔드포인트에 개별 한도를 건다. 초과 시 `rate-limit-exceeded`(429).
 * 문서 ID는 `${scope}-${uid}` — 근무 뮤테이션(uid 단독 문서)과 같은 컬렉션을 공유한다.
 * `expireAt`(TTL 정책 필드)은 창 끝 + 하루다. `expireAfterMs`를 주면 쓴 때 + 그 값으로 바꾼다(가입 버킷 48시간 — IP처럼 키가 끝없이
 * 늘어나는 무인증 버킷). 창보다 길게 줘야 진행 중인 창이 지워지지 않는다.
 */
export async function consumeScopedRateLimit(
  db: Firestore,
  scope: string,
  uid: string,
  now: string,
  options: { maxAttempts: number; windowMs?: number; expireAfterMs?: number },
): Promise<void> {
  const ref = db.collection(RATE_LIMIT_COLLECTION).doc(`${scope}-${uid}`);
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
    const expireAt = options.expireAfterMs === undefined
      ? rateLimitBucketExpireAt(nextState.windowStartAt, options.windowMs ?? SCHEDULE_MUTATION_RATE_LIMIT_WINDOW_MS)
      : new Date(Date.parse(now) + options.expireAfterMs);
    transaction.set(ref, { ...nextState, updatedAt: now, updatedBy: uid, expireAt } satisfies RateLimitBucket, { merge: true });
  });
}
