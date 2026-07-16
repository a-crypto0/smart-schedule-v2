import { apiError, apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { randomInt } from "node:crypto";
import { getAdminAuth, getAdminDb, requireAdmin } from "@/server/firebase/admin";
import { consumeScopedRateLimit } from "@/server/security/rateLimit";
import { buildUserAdminAuditLog } from "@/domain/audit/auditLog";
import { FieldValue } from "@/server/firebase/firestore";
import { compensateAccountMutation } from "@/domain/admin/accountConsistency";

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
    const { uid } = await readJsonBody(request);
    if (!uid || typeof uid !== "string") {
      return apiError("Invalid uid parameter", 400);
    }

    const newPassword = generateTempPassword();
    const adminAuth = getAdminAuth();
    const adminDb = getAdminDb();
    await consumeScopedRateLimit(adminDb, "password-reset", actor.uid, new Date().toISOString(), { maxAttempts: 10 });
    const userRef = adminDb.collection("users").doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
      return apiError("user-not-found", 404);
    }
    const now = new Date().toISOString();
    const batch = adminDb.batch();
    const auditRef = adminDb.collection("auditLogs").doc();
    // 재설정한 비밀번호도 임시 — 사용자가 다시 로그인하면 변경 강제
    batch.update(userRef, { mustChangePassword: true });
    batch.set(auditRef, buildUserAdminAuditLog({
      action: "admin.password.reset",
      actor: { ...actor, role: "admin" },
      target: { uid, ...userSnap.data() },
      timestamp: now,
    }));
    await batch.commit();

    try {
      await adminAuth.updateUser(uid, { password: newPassword });
    } catch (error) {
      await compensateAccountMutation(error, async () => {
        const compensation = adminDb.batch();
        compensation.update(userRef, {
          mustChangePassword: Object.hasOwn(userSnap.data() ?? {}, "mustChangePassword")
            ? userSnap.data()!.mustChangePassword
            : FieldValue.delete(),
        });
        compensation.delete(auditRef);
        await compensation.commit();
      });
    }

    return NextResponse.json({ success: true, newPassword });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
