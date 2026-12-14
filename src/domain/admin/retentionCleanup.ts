// src/domain/admin/retentionCleanup.ts — 관리 › 데이터 '오래된 기록 정리'의 계획과 요청·응답 모양(설계 D8-06 · 실행 목록 E59)
//
// 보존 규칙(근무 불가 월 문서 1년·호출 제한 버킷 만료일)은 그 규칙을 배포한 뒤 쓰는 문서에만 붙는다. 그 전에 쌓인 문서를 한 번 정리하는
// 일을 운영 스크립트 대신 관리자 단추로 둔다 — 운영자가 스크립트를 돌릴 수 없다(설계 D10-07과 같은 이유). 서버 라우트
// `src/server/routes/admin/retention.ts`와 화면 서비스가 같은 타입을 쓴다.
import { availabilityMonthExpireAt, isAvailabilityMonthExpired } from "@/domain/availability/availabilityRetention";

/** `workerAvailability`의 월 문서 id — 상시 문서(`weekly`)는 사람 단위라 보존 기간이 없다. */
const AVAILABILITY_MONTH_DOC_ID = /^\d{4}-\d{2}$/;

/** 정리할(정리한) 문서 수 — 미리 보기와 실행이 같은 모양이다. */
export interface RetentionCleanupCounts {
  /** 근무 불가 월 문서 중 만료일(`expireAt`)이 없어 붙일 것 */
  availabilityMonthsTagged: number;
  /** 보존 기간(그 달 끝 + 1년)이 지나 지울 근무 불가 월 문서 */
  availabilityMonthsExpired: number;
  /** 창이 시작된 지 이틀 넘은 호출 제한 기록(`RATE_LIMIT_BUCKET_STALE_AFTER_MS` — 모든 창은 하루 이하) */
  staleRateLimitBuckets: number;
  /** 옛 연 단위 현황 이월 캐시 `reportCaches/monthlyUsage-{YYYY}` — 지금은 달마다 `monthlyUsage-{YYYY-MM}`이라 아무도 읽지 않는다 */
  legacyMonthlyUsageCaches: number;
}

export interface RetentionCleanupResponse {
  /** false = 미리 보기(읽기만) */
  applied: boolean;
  counts: RetentionCleanupCounts;
  /** 한 번에 지우는 호출 제한 기록 수(`MAX_BUCKET_DELETES_PER_RUN`)보다 많아 남은 것이 있다 — 한 번 더 누른다 */
  bucketsRemaining: boolean;
}

/** 실행 1회가 지우는 호출 제한 기록의 상한 — 1건 = 읽기 1·삭제 1. */
export const MAX_BUCKET_DELETES_PER_RUN = 1000;

export function emptyRetentionCounts(): RetentionCleanupCounts {
  return { availabilityMonthsTagged: 0, availabilityMonthsExpired: 0, staleRateLimitBuckets: 0, legacyMonthlyUsageCaches: 0 };
}

export function retentionCountTotal(counts: RetentionCleanupCounts): number {
  return counts.availabilityMonthsTagged + counts.availabilityMonthsExpired + counts.staleRateLimitBuckets + counts.legacyMonthlyUsageCaches;
}

export interface AvailabilityMonthDocRow {
  id: string;
  hasExpireAt: boolean;
}

/**
 * 근무 불가 월 문서 정리 계획 — 보존 기간이 지난 달은 지우고(TTL을 아직 켜지 않았어도 지워지게), 남는 달 중 만료일이 없는 것에만
 * 붙인다. 만료일이 이미 있는 문서는 서버 쓰기가 붙인 것이라 건드리지 않는다.
 */
export function planAvailabilityRetention(
  rows: readonly AvailabilityMonthDocRow[],
  now: Date,
): { tag: Array<{ id: string; expireAt: Date }>; expired: string[] } {
  const months = rows.filter((row) => AVAILABILITY_MONTH_DOC_ID.test(row.id));
  return {
    expired: months.filter((row) => isAvailabilityMonthExpired(row.id, now)).map((row) => row.id),
    tag: months
      .filter((row) => !row.hasExpireAt && !isAvailabilityMonthExpired(row.id, now))
      .map((row) => ({ id: row.id, expireAt: availabilityMonthExpireAt(row.id) })),
  };
}

/** 옛 연 단위 이월 캐시를 찾을 첫 해 — 문서 id를 직접 찾는다(해마다 1읽기, 내년까지). */
export const LEGACY_MONTHLY_USAGE_FIRST_YEAR = 2020;

export function legacyMonthlyUsageCacheIds(now: Date): string[] {
  const ids: string[] = [];
  for (let year = LEGACY_MONTHLY_USAGE_FIRST_YEAR; year <= now.getUTCFullYear() + 1; year += 1) ids.push(`monthlyUsage-${year}`);
  return ids;
}
