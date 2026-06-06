import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb, requireAdmin } from "@/lib/firebase-admin";
import { buildUserAdminAuditLog } from "@/utils/auditLog";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const { loginId, password, name, role } = await request.json();

    if (!loginId || !password || !name || !role) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }
    if (!["admin", "staff", "coach", "worker"].includes(role)) {
      return NextResponse.json({ error: "Invalid role" }, { status: 400 });
    }

    const adminAuth = getAdminAuth();
    const adminDb = getAdminDb();
    const email = `${loginId}@center.local`;
    const credential = await adminAuth.createUser({ email, password, displayName: name, disabled: false });
    const now = new Date().toISOString();
    const userData = {
      uid: credential.uid,
      loginId,
      name,
      role,
      email,
      isActive: true,
      createdAt: now,
    };
    const batch = adminDb.batch();
    batch.set(adminDb.collection("users").doc(credential.uid), userData);
    batch.set(adminDb.collection("auditLogs").doc(), buildUserAdminAuditLog({
      action: "admin.account.create",
      actor: { ...actor, role: "admin" },
      target: userData,
      timestamp: now,
    }));
    await batch.commit();

    return NextResponse.json({ success: true, uid: credential.uid });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    const status = message === "missing-token" ? 401 : message === "admin-required" || message === "active-user-required" ? 403 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
