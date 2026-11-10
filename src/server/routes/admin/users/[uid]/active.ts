import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { getAdminAuth, getAdminDb, requireAdmin } from "@/server/firebase/admin";
import { queueWorkerDirectoryUpdate } from "@/server/directory/workerDirectory";
import { buildUserAdminAuditLog } from "@/domain/audit/auditLog";
import { compensateAccountMutation } from "@/domain/admin/accountConsistency";
import { apiError, apiErrorResponse } from "@/server/http/apiErrorResponse";

export const runtime = "nodejs";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ uid: string }> },
) {
  try {
    const actor = await requireAdmin(request.headers.get("authorization"), { checkRevoked: true });
    const { uid } = await params;
    const { isActive } = await readJsonBody(request);
    if (typeof isActive !== "boolean") {
      return apiError("Invalid isActive", 400);
    }

    const adminAuth = getAdminAuth();
    const adminDb = getAdminDb();
    const userRef = adminDb.collection("users").doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) throw new Error("user-not-found");
    const target = { uid, ...userSnap.data(), isActive };
    const authUser = await adminAuth.getUser(uid);
    await adminAuth.updateUser(uid, { disabled: !isActive });
    const now = new Date().toISOString();
    const batch = adminDb.batch();
    batch.update(userRef, { isActive });
    // 비활성화하면 디렉터리에서 빠진다(항목이 null이 되어 키가 삭제된다).
    queueWorkerDirectoryUpdate(batch, adminDb, uid, target, now);
    batch.set(adminDb.collection("auditLogs").doc(), buildUserAdminAuditLog({
      action: "admin.user.active.update",
      actor: { ...actor, role: "admin" },
      target,
      timestamp: now,
    }));
    try {
      await batch.commit();
    } catch (error) {
      await compensateAccountMutation(error, () => adminAuth.updateUser(uid, { disabled: authUser.disabled }));
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
