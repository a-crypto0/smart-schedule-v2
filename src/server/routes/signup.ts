import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { getAdminAuth, getAdminDb } from "@/server/firebase/admin";
import { consumeScopedRateLimit } from "@/server/security/rateLimit";
import { requestIpKey } from "@/server/security/requestIp";
import type { Firestore } from "@/server/firebase/firestore";
import { buildUserAdminAuditLog } from "@/domain/audit/auditLog";
import { validateSignupInput } from "@/domain/access/signup";

export const runtime = "nodejs";

// 무인증 공개 엔드포인트 — 남용 대비 레이트리밋(요청 IP별 + 전역 분당 + 전역 일일)과 승인 대기 상한.
// 가입 1건이 쓰기 4건이라 분당 한도만으로는 IP 하나가 하루 ≈28,800 쓰기(Spark 20,000 초과)를 냈다(B5-002).
const SIGNUP_IP_MAX_ATTEMPTS = 5;
const SIGNUP_GLOBAL_MAX_ATTEMPTS = 30;
// 일일 시도 상한(24시간 창) — 통과 1건이 쓰기 최대 5건(버킷 3 + users·auditLogs)이라 하루 쓰기를
// IP 수와 무관하게 ≈500건으로 묶는다.
const SIGNUP_DAILY_MAX_ATTEMPTS = 100;
const SIGNUP_DAILY_WINDOW_MS = 24 * 60 * 60 * 1000;
// 승인 대기 상한 — 평소 대기는 몇 건이다. 넘으면 관리자가 승인·거절할 때까지 받지 않는다
// (스팸 신청이 승인 목록을 덮어 진짜 신청을 놓치는 것도 함께 막는다).
// 두 상한 모두 정상 가입은 넉넉히 받는다 — 첫 도입처럼 한꺼번에 받을 때는 관리자의 계정 추가를 쓴다.
const MAX_PENDING_SIGNUPS = 30;
// 버킷 문서 TTL(운영자가 `expireAt` TTL 정책을 켜야 지워진다) — 가장 긴 일일 창보다 길게 둔다.
const SIGNUP_BUCKET_TTL_MS = 2 * SIGNUP_DAILY_WINDOW_MS;

/** 승인 대기 건수 확인 — count 집계라 대기 1,000건당 읽기 1건, 쓰기 0건. */
async function assertSignupNotPaused(db: Firestore): Promise<void> {
  const pending = await db.collection("users").where("approvalStatus", "==", "pending").count().get();
  if (pending.data().count >= MAX_PENDING_SIGNUPS) throw new Error("signup-paused");
}

async function consumeSignupDailyLimit(db: Firestore, now: string): Promise<void> {
  try {
    await consumeScopedRateLimit(db, "signup-daily", "all", now, {
      maxAttempts: SIGNUP_DAILY_MAX_ATTEMPTS,
      windowMs: SIGNUP_DAILY_WINDOW_MS,
      expireAfterMs: SIGNUP_BUCKET_TTL_MS,
    });
  } catch (error) {
    if (error instanceof Error && error.message === "rate-limit-exceeded") throw new Error("signup-daily-limit");
    throw error;
  }
}

function isEmailAlreadyExists(error: unknown): boolean {
  return typeof error === "object" && error !== null
    && (error as { code?: unknown }).code === "auth/email-already-exists";
}

export async function POST(request: NextRequest) {
  try {
    const input = validateSignupInput(await readJsonBody(request));

    const adminAuth = getAdminAuth();
    const adminDb = getAdminDb();
    const now = new Date().toISOString();
    // 거부가 싼 것부터 — 버킷은 거부 때 읽기 1건만 쓰고, 통과할 때만 쓴다.
    // 일일 버킷을 맨 앞에 둔다: 뒤에 두면 일일 상한에 걸린 뒤에도 IP 버킷 쓰기가 IP마다 분당 5건씩
    // 이어져 IP 몇 개로 다시 쓰기 한도를 넘기고, 대기 count를 앞에 두면 일일 상한에 걸린 요청도
    // 읽기를 2건씩 써 읽기 한도가 두 배 빨리 닳는다. 대기 상한 거부도 일일 시도 1건을 쓰므로
    // 멈춘 동안의 거부는 하루 100건까지만 읽기 2건·쓰기 1건이고 그 뒤로는 읽기 1건이다.
    await consumeSignupDailyLimit(adminDb, now);
    await assertSignupNotPaused(adminDb);
    // IP 버킷은 일일·전역(`signup-daily-all`·`signup-global-all`)과 문서 ID가 겹칠 수 없는 스코프로 둔다.
    await consumeScopedRateLimit(adminDb, "signup-ip", requestIpKey(request.headers), now, {
      maxAttempts: SIGNUP_IP_MAX_ATTEMPTS,
      expireAfterMs: SIGNUP_BUCKET_TTL_MS,
    });
    await consumeScopedRateLimit(adminDb, "signup-global", "all", now, {
      maxAttempts: SIGNUP_GLOBAL_MAX_ATTEMPTS,
      expireAfterMs: SIGNUP_BUCKET_TTL_MS,
    });

    const email = `${input.loginId}@center.local`;
    let createdUid: string | null = null;
    try {
      // 승인 전에는 로그인 자체가 불가능하도록 Auth 계정을 disabled로 생성한다.
      const credential = await adminAuth.createUser({
        email,
        password: input.password,
        displayName: input.name,
        disabled: true,
      });
      createdUid = credential.uid;

      // 역할은 항상 지원인력으로 신청되고, 관리자가 승인하면서 조정한다.
      const userData = {
        uid: credential.uid,
        loginId: input.loginId,
        name: input.name,
        role: "worker" as const,
        roles: ["worker"],
        email,
        isActive: false,
        approvalStatus: "pending" as const,
        createdAt: now,
      };
      const batch = adminDb.batch();
      batch.set(adminDb.collection("users").doc(credential.uid), userData);
      batch.set(adminDb.collection("auditLogs").doc(), buildUserAdminAuditLog({
        action: "user.signup.request",
        actor: { uid: credential.uid, name: input.name, role: userData.role },
        target: userData,
        timestamp: now,
      }));
      await batch.commit();
    } catch (error) {
      // Auth 계정만 생성되고 문서 기록에 실패하면 아이디가 영구 점유되므로 롤백한다.
      if (createdUid) {
        await Promise.allSettled([
          adminAuth.deleteUser(createdUid),
          adminDb.collection("users").doc(createdUid).delete(),
        ]);
      }
      if (isEmailAlreadyExists(error)) throw new Error("login-id-taken");
      throw error;
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
