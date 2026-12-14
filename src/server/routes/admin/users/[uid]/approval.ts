// src/server/routes/admin/users/[uid]/approval.ts
import { apiError, apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { getAdminAuth, getAdminDb, requireAdmin } from "@/server/firebase/admin";
import { queueWorkerDirectoryUpdate } from "@/server/directory/workerDirectory";
import { buildUserAdminAuditLog } from "@/domain/audit/auditLog";
import { parseRolesInput, primaryRole } from "@/domain/access/roles";
import { compensateAccountMutation } from "@/domain/admin/accountConsistency";
import { isValidFirestoreDocumentId } from "@/domain/shared/documentId";
import { meterRoute } from "@/server/firebase/readMeter";

// 회원가입 신청(approvalStatus: "pending") 계정의 승인/거절 — admin 전용.
// 승인: Auth 계정 활성화 + isActive/approvalStatus 갱신. 가입은 항상 worker로
//       신청되므로, 관리자가 승인하면서 roles를 함께 보내 역할을 조정할 수 있다.
// 거절: Auth 계정과 사용자 문서를 삭제해 아이디를 다시 사용할 수 있게 한다.
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ uid: string }> },
) {
  meterRoute("POST /api/admin/users/[uid]/approval");
  try {
    const actor = await requireAdmin(request.headers.get("authorization"), { checkRevoked: true });
    const { uid } = await params;
    // 비밀번호 초기화와 같은 검사 — "/"가 든 uid는 Admin SDK 경로 오류로 500이 됐다.
    if (!isValidFirestoreDocumentId(uid)) throw new Error("invalid-uid");
    const { action, roles: rawRoles } = await readJsonBody(request);
    if (action !== "approve" && action !== "reject") {
      return apiError("invalid-action");
    }

    // 승인 시 역할 조정(선택). 생략하면 신청 당시 역할(worker)을 유지한다.
    let roles: ReturnType<typeof parseRolesInput> | undefined;
    if (action === "approve" && rawRoles !== undefined) {
      roles = parseRolesInput(rawRoles);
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
    const auditRef = adminDb.collection("auditLogs").doc();
    const previousAuthDisabled = action === "approve" ? (await adminAuth.getUser(uid)).disabled : undefined;

    if (action === "approve") {
      await adminAuth.updateUser(uid, { disabled: false });
      const update = {
        isActive: true,
        approvalStatus: "approved",
        approvedAt: now,
        approvedBy: actor.uid,
        ...(roles && { roles, role: primaryRole({ roles })! }),
      };
      batch.update(userRef, update);
      queueWorkerDirectoryUpdate(batch, adminDb, uid, { ...target, ...update }, now);
      batch.set(auditRef, buildUserAdminAuditLog({
        action: "admin.signup.approve",
        actor: { ...actor, role: "admin" },
        target: { ...target, uid, ...update },
        timestamp: now,
      }));
    } else {
      batch.delete(userRef);
      // 거절은 계정을 지운다 — 디렉터리에서도 빼야 한다(항목 null → 키 삭제).
      queueWorkerDirectoryUpdate(batch, adminDb, uid, null, now);
      batch.set(auditRef, buildUserAdminAuditLog({
        action: "admin.signup.reject",
        actor: { ...actor, role: "admin" },
        target: { ...target, uid },
        timestamp: now,
      }));
      await batch.commit();
      try {
        await adminAuth.deleteUser(uid);
      } catch (error) {
        await compensateAccountMutation(error, async () => {
          const compensation = adminDb.batch();
          compensation.set(userRef, target);
          queueWorkerDirectoryUpdate(compensation, adminDb, uid, target, now);
          compensation.delete(auditRef);
          await compensation.commit();
        });
      }
      return NextResponse.json({ success: true });
    }

    try {
      await batch.commit();
    } catch (error) {
      await compensateAccountMutation(error, () => adminAuth.updateUser(uid, { disabled: previousAuthDisabled! }));
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
