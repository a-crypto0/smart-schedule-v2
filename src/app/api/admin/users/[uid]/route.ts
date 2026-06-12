import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb, requireAdmin } from "@/lib/firebase-admin";
import { buildUserAdminAuditLog } from "@/utils/auditLog";
import { normalizeRoles, primaryRole } from "@/utils/roles";

export const runtime = "nodejs";

function statusFor(message: string): number {
  if (message === "missing-token") return 401;
  if (message === "admin-required" || message === "active-user-required") return 403;
  if (message === "user-not-found") return 404;
  if (message.startsWith("invalid-") || message === "cannot-remove-own-admin") return 400;
  return 500;
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ uid: string }> },
) {
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const { uid } = await params;
    const body = await request.json();

    const update: { name?: string; roles?: string[]; role?: string } = {};

    if (body.name !== undefined) {
      if (typeof body.name !== "string" || body.name.trim().length === 0 || body.name.trim().length > 100) {
        throw new Error("invalid-name");
      }
      update.name = body.name.trim();
    }

    if (body.roles !== undefined) {
      const roles = normalizeRoles(body.roles);
      if (roles.length === 0) throw new Error("invalid-roles");
      // 관리자 본인의 관리자 역할 제거 방지 (셀프 락아웃 방지)
      if (uid === actor.uid && !roles.includes("admin")) throw new Error("cannot-remove-own-admin");
      update.roles = roles;
      update.role = primaryRole({ roles })!;
    }

    if (update.name === undefined && update.roles === undefined) {
      throw new Error("invalid-empty-update");
    }

    const adminDb = getAdminDb();
    const userRef = adminDb.collection("users").doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) throw new Error("user-not-found");

    if (update.name !== undefined) {
      await getAdminAuth().updateUser(uid, { displayName: update.name });
    }

    const now = new Date().toISOString();
    const target = { uid, ...userSnap.data(), ...update };
    const batch = adminDb.batch();
    batch.update(userRef, update);
    batch.set(adminDb.collection("auditLogs").doc(), buildUserAdminAuditLog({
      action: "admin.account.update",
      actor: { ...actor, role: "admin" },
      target,
      timestamp: now,
    }));
    await batch.commit();

    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: statusFor(message) });
  }
}
