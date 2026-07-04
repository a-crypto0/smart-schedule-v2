import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb, requireActiveUser } from "@/lib/firebase-admin";
import { consumeScopedRateLimit } from "@/lib/mutationRateLimit";
import { buildUserAdminAuditLog } from "@/utils/auditLog";

export const runtime = "nodejs";

function statusFor(message: string): number {
  if (message === "missing-token") return 401;
  if (message === "active-user-required") return 403;
  if (message === "rate-limit-exceeded") return 429;
  if (message.startsWith("invalid-")) return 400;
  return 500;
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireActiveUser(request.headers.get("authorization"));
    const { newPassword } = await request.json();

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
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: statusFor(message) });
  }
}
