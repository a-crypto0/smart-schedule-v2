import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb, requireAdmin } from "@/lib/firebase-admin";
import { buildUserAdminAuditLog } from "@/utils/auditLog";
import { apiErrorStatus } from "@/utils/apiErrorStatus";

export const runtime = "nodejs";

// 회원가입 신청(approvalStatus: "pending") 계정의 승인/거절 — admin 전용.
// 승인: Auth 계정 활성화 + isActive/approvalStatus 갱신.
// 거절: Auth 계정과 사용자 문서를 삭제해 아이디를 다시 사용할 수 있게 한다.
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ uid: string }> },
) {
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const { uid } = await params;
    const { action } = await request.json();
    if (action !== "approve" && action !== "reject") {
      return NextResponse.json({ error: "invalid-action" }, { status: 400 });
    }

    const adminAuth = getAdminAuth();
    const adminDb = getAdminDb();
    const userRef = adminDb.collection("users").doc(uid);
    const userSnap = await userRef.get();
    const target = userSnap.data();
    if (!target) throw new Error("user-not-found");
    if (target.approvalStatus !== "pending") throw new Error("signup-not-pending");

    const now = new Date().toISOString();
    const batch = adminDb.batch();

    if (action === "approve") {
      await adminAuth.updateUser(uid, { disabled: false });
      batch.update(userRef, {
        isActive: true,
        approvalStatus: "approved",
        approvedAt: now,
        approvedBy: actor.uid,
      });
      batch.set(adminDb.collection("auditLogs").doc(), buildUserAdminAuditLog({
        action: "admin.signup.approve",
        actor: { ...actor, role: "admin" },
        target: { ...target, uid, isActive: true },
        timestamp: now,
      }));
    } else {
      await adminAuth.deleteUser(uid);
      batch.delete(userRef);
      batch.set(adminDb.collection("auditLogs").doc(), buildUserAdminAuditLog({
        action: "admin.signup.reject",
        actor: { ...actor, role: "admin" },
        target: { ...target, uid },
        timestamp: now,
      }));
    }
    await batch.commit();

    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: apiErrorStatus(message) });
  }
}
