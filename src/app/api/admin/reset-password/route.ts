import { NextRequest, NextResponse } from "next/server";
import { randomInt } from "node:crypto";
import { getAdminAuth, getAdminDb, requireAdmin } from "@/lib/firebase-admin";
import { consumeScopedRateLimit } from "@/lib/mutationRateLimit";
import { buildUserAdminAuditLog } from "@/utils/auditLog";

export const runtime = "nodejs";

function generateTempPassword(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*";
  let password = "";
  for (let i = 0; i < 16; i++) password += chars.charAt(randomInt(chars.length));
  return password;
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const { uid } = await request.json();
    if (!uid || typeof uid !== "string") {
      return NextResponse.json({ error: "Invalid uid parameter" }, { status: 400 });
    }

    const newPassword = generateTempPassword();
    const adminAuth = getAdminAuth();
    const adminDb = getAdminDb();
    await consumeScopedRateLimit(adminDb, "password-reset", actor.uid, new Date().toISOString(), { maxAttempts: 10 });
    const userRef = adminDb.collection("users").doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
      return NextResponse.json({ error: "user-not-found" }, { status: 404 });
    }
    await adminAuth.updateUser(uid, { password: newPassword });
    const now = new Date().toISOString();
    const batch = adminDb.batch();
    // 재설정한 비밀번호도 임시 — 사용자가 다시 로그인하면 변경 강제
    batch.update(userRef, { mustChangePassword: true });
    batch.set(adminDb.collection("auditLogs").doc(), buildUserAdminAuditLog({
      action: "admin.password.reset",
      actor: { ...actor, role: "admin" },
      target: { uid, ...userSnap.data() },
      timestamp: now,
    }));
    await batch.commit();

    return NextResponse.json({ success: true, newPassword });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    const status = message === "missing-token" ? 401
      : message === "admin-required" || message === "active-user-required" ? 403
      : message === "rate-limit-exceeded" ? 429
      : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
