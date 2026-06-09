import { NextRequest, NextResponse } from "next/server";
import { randomInt } from "node:crypto";
import { getAdminAuth, getAdminDb, requireAdmin } from "@/lib/firebase-admin";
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
    await adminAuth.updateUser(uid, { password: newPassword });
    const userSnap = await adminDb.collection("users").doc(uid).get();
    await adminDb.collection("auditLogs").doc().set(buildUserAdminAuditLog({
      action: "admin.password.reset",
      actor: { ...actor, role: "admin" },
      target: { uid, ...userSnap.data() },
      timestamp: new Date().toISOString(),
    }));

    return NextResponse.json({ success: true, newPassword });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    const status = message === "missing-token" ? 401 : message === "admin-required" || message === "active-user-required" ? 403 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
