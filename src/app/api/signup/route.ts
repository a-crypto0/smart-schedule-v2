import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import { consumeScopedRateLimit } from "@/lib/mutationRateLimit";
import { buildUserAdminAuditLog } from "@/domain/audit/auditLog";
import { validateSignupInput } from "@/domain/access/signup";
import { apiErrorStatus } from "@/domain/shared/apiErrorStatus";

export const runtime = "nodejs";

// 무인증 공개 엔드포인트 — 남용 대비 이중 레이트리밋(요청 IP별 + 전역).
const SIGNUP_IP_MAX_ATTEMPTS = 5;
const SIGNUP_GLOBAL_MAX_ATTEMPTS = 30;

function requestIpKey(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    ?? request.headers.get("x-real-ip")?.trim()
    ?? "unknown";
  // Firestore 문서 ID로 안전한 문자만 남긴다 (IPv6 콜론 등 치환)
  return forwarded.replace(/[^a-zA-Z0-9.-]/g, "_").slice(0, 64) || "unknown";
}

function isEmailAlreadyExists(error: unknown): boolean {
  return typeof error === "object" && error !== null
    && (error as { code?: unknown }).code === "auth/email-already-exists";
}

export async function POST(request: NextRequest) {
  try {
    const input = validateSignupInput(await request.json().catch(() => ({})));

    const adminAuth = getAdminAuth();
    const adminDb = getAdminDb();
    const now = new Date().toISOString();
    await consumeScopedRateLimit(adminDb, "signup", requestIpKey(request), now, {
      maxAttempts: SIGNUP_IP_MAX_ATTEMPTS,
    });
    await consumeScopedRateLimit(adminDb, "signup-global", "all", now, {
      maxAttempts: SIGNUP_GLOBAL_MAX_ATTEMPTS,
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
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: apiErrorStatus(message) });
  }
}
