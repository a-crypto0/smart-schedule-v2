import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { getAdminAuth, getAdminDb, requireActiveUser } from "@/server/firebase/admin";
import { consumeScopedRateLimit } from "@/server/security/rateLimit";
import { buildUserAdminAuditLog } from "@/domain/audit/auditLog";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const user = await requireActiveUser(request.headers.get("authorization"));
    const { newPassword } = await readJsonBody(request);

    if (typeof newPassword !== "string" || newPassword.length < 6 || newPassword.length > 128) {
      throw new Error("invalid-password");
    }

    const adminAuth = getAdminAuth();
    const adminDb = getAdminDb();
    await consumeScopedRateLimit(adminDb, "password-change", user.uid, new Date().toISOString(), { maxAttempts: 5 });
    await adminAuth.updateUser(user.uid, { password: newPassword });

    const now = new Date().toISOString();
    const userRef = adminDb.collection("users").doc(user.uid);
    const batch = adminDb.batch();
    batch.update(userRef, { mustChangePassword: false });
    batch.set(adminDb.collection("auditLogs").doc(), buildUserAdminAuditLog({
      action: "account.password.change",
      actor: { uid: user.uid, name: user.name, role: user.role },
      target: { uid: user.uid, name: user.name, role: user.role },
      timestamp: now,
    }));
    await batch.commit();

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
