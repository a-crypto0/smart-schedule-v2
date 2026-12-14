// src/server/routes/admin/retention.ts — 관리 › 데이터 '오래된 기록 정리'(설계 D8-06 · 실행 목록 E59 한 번 정리)
//
// 보존 규칙은 배포 뒤 쓰는 문서에만 붙어, 그 전에 쌓인 문서가 남는다. 운영 스크립트(변경 전 값·감사 — `scripts/lib/migrationRunner.ts`)
// 대신 관리자 단추로 둔다 — 운영자가 스크립트를 돌릴 수 없다(설계 D10-07과 같은 이유). 지우는 것은 보존 기간이 지나 원래 지워질
// 문서뿐이라 변경 전 값을 남기지 않는다(감사 로그에 종류별 건수만).
//  ① 근무 불가 월 문서 — 그 달 끝 + 1년이 지난 문서는 지우고, 남는 달 중 만료일 없는 것에 `expireAt`을 붙인다(계획 `planAvailabilityRetention`).
//  ② 호출 제한 기록 — 창이 시작된 지 이틀 넘은 버킷(`RATE_LIMIT_BUCKET_STALE_AFTER_MS`)을 지운다. 실행 1회에 `MAX_BUCKET_DELETES_PER_RUN`까지.
//     지우는 사이 같은 사람이 그 범위를 부르면 그 1회의 셈이 사라질 뿐이다(창은 이미 끝났다).
//  ③ 옛 연 단위 이월 캐시 `reportCaches/monthlyUsage-{YYYY}` — 문서 id로 찾아 지운다.
// 두 단계: `apply`가 없으면 **미리 보기**(읽기만 — 건수), `apply: true`면 다시 읽고 정리한다.
// 읽기: 근무 불가 문서 전부(수십) + 버킷 count(1천 건당 1) + 옛 캐시 id(해마다 1) — 실행은 지울 버킷만큼 더.
import { NextRequest, NextResponse } from "next/server";
import { COLLECTIONS } from "@/constants/collections";
import {
  emptyRetentionCounts,
  legacyMonthlyUsageCacheIds,
  MAX_BUCKET_DELETES_PER_RUN,
  planAvailabilityRetention,
  retentionCountTotal,
  type RetentionCleanupCounts,
  type RetentionCleanupResponse,
} from "@/domain/admin/retentionCleanup";
import { buildRetentionCleanupAuditLog } from "@/domain/audit/auditLog";
import { REPORT_CACHES } from "@/server/cache/reportCacheStore";
import { getAdminDb, requireAdmin } from "@/server/firebase/admin";
import type { DocumentReference, Firestore } from "@/server/firebase/firestore";
import { meterRoute } from "@/server/firebase/readMeter";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { readJsonBody } from "@/server/http/jsonBody";
import { consumeScopedRateLimit, RATE_LIMIT_BUCKET_STALE_AFTER_MS, RATE_LIMIT_COLLECTION } from "@/server/security/rateLimit";

/** 미리 보기·실행을 합쳐 관리자 1명이 1시간에 부를 수 있는 횟수. */
const RETENTION_RATE_LIMIT = { maxAttempts: 10, windowMs: 60 * 60 * 1000 };
/** 배치 1개의 쓰기 수 — Firestore 배치 상한(500) 아래. */
const BATCH_WRITES = 450;

type CountKey = keyof RetentionCleanupCounts;
type CleanupWrite =
  | { kind: "delete"; ref: DocumentReference; count: CountKey }
  | { kind: "tag"; ref: DocumentReference; expireAt: Date; count: CountKey };

interface RetentionSurvey {
  counts: RetentionCleanupCounts;
  bucketsRemaining: boolean;
  /** 실행일 때만 — 미리 보기는 버킷을 받지 않는다(count만) */
  writes: CleanupWrite[];
}

async function surveyRetention(db: Firestore, now: Date, apply: boolean): Promise<RetentionSurvey> {
  const availability = db.collection(COLLECTIONS.WORKER_AVAILABILITY);
  const staleBuckets = db.collection(RATE_LIMIT_COLLECTION)
    .where("windowStartAt", "<", new Date(now.getTime() - RATE_LIMIT_BUCKET_STALE_AFTER_MS).toISOString());
  const legacyRefs = legacyMonthlyUsageCacheIds(now).map((id) => db.collection(REPORT_CACHES).doc(id));

  const [availabilitySnap, bucketCount, legacySnaps] = await Promise.all([
    availability.get(),
    staleBuckets.count().get(),
    db.getAll(...legacyRefs),
  ]);
  const plan = planAvailabilityRetention(
    availabilitySnap.docs.map((doc) => ({ id: doc.id, hasExpireAt: doc.data()?.expireAt !== undefined })),
    now,
  );
  const legacy = legacySnaps.filter((snap) => snap.exists);
  const totalBuckets = bucketCount.data().count;
  const bucketDocs = apply && totalBuckets > 0 ? (await staleBuckets.limit(MAX_BUCKET_DELETES_PER_RUN).get()).docs : [];

  const writes: CleanupWrite[] = apply ? [
    ...plan.expired.map((id) => ({ kind: "delete" as const, ref: availability.doc(id), count: "availabilityMonthsExpired" as const })),
    ...plan.tag.map(({ id, expireAt }) => ({ kind: "tag" as const, ref: availability.doc(id), expireAt, count: "availabilityMonthsTagged" as const })),
    ...bucketDocs.map((doc) => ({ kind: "delete" as const, ref: doc.ref, count: "staleRateLimitBuckets" as const })),
    ...legacy.map((snap) => ({ kind: "delete" as const, ref: snap.ref, count: "legacyMonthlyUsageCaches" as const })),
  ] : [];
  return {
    counts: {
      availabilityMonthsTagged: plan.tag.length,
      availabilityMonthsExpired: plan.expired.length,
      staleRateLimitBuckets: apply ? bucketDocs.length : Math.min(totalBuckets, MAX_BUCKET_DELETES_PER_RUN),
      legacyMonthlyUsageCaches: legacy.length,
    },
    bucketsRemaining: totalBuckets > MAX_BUCKET_DELETES_PER_RUN,
    writes,
  };
}

/** 배치마다 커밋하고 커밋한 몫만 센다 — 도중에 실패하면 그때까지의 건수로 '도중에 멈춤'을 남기고 던진다(다시 누르면 나머지). */
async function applyRetention(
  db: Firestore,
  survey: RetentionSurvey,
  actor: { uid: string; name: string },
): Promise<RetentionCleanupResponse> {
  const done = emptyRetentionCounts();
  const record = async (incomplete: boolean) => {
    if (retentionCountTotal(done) === 0) return;
    await db.collection("auditLogs").doc().set(
      buildRetentionCleanupAuditLog({ ...actor, role: "admin" }, { ...done, incomplete }, new Date().toISOString()),
    );
  };
  try {
    for (let start = 0; start < survey.writes.length; start += BATCH_WRITES) {
      const chunk = survey.writes.slice(start, start + BATCH_WRITES);
      const batch = db.batch();
      for (const write of chunk) {
        if (write.kind === "delete") batch.delete(write.ref);
        else batch.set(write.ref, { expireAt: write.expireAt }, { merge: true });
      }
      await batch.commit();
      for (const write of chunk) done[write.count] += 1;
    }
  } catch (error) {
    await record(true).catch((auditError) => console.error("retention cleanup audit failed", auditError));
    throw error;
  }
  await record(false);
  return { applied: true, counts: done, bucketsRemaining: survey.bucketsRemaining };
}

export async function POST(request: NextRequest) {
  meterRoute("POST /api/admin/retention");
  try {
    const actor = await requireAdmin(request.headers.get("authorization"), { checkRevoked: true });
    const body = await readJsonBody(request);
    const apply = body.apply === true;
    const db = getAdminDb();
    const now = new Date();
    await consumeScopedRateLimit(db, "retention-cleanup", actor.uid, now.toISOString(), RETENTION_RATE_LIMIT);
    const survey = await surveyRetention(db, now, apply);
    if (!apply) {
      return NextResponse.json({ applied: false, counts: survey.counts, bucketsRemaining: survey.bucketsRemaining } satisfies RetentionCleanupResponse);
    }
    return NextResponse.json(await applyRetention(db, survey, actor) satisfies RetentionCleanupResponse);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
