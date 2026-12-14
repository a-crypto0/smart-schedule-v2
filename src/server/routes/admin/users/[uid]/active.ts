// src/server/routes/admin/users/[uid]/active.ts
// PATCH /api/admin/users/[uid]/active — 계정 사용 중지·재개(관리자 전용). Auth의 사용 중지를 먼저 바꾸고, 사용자 문서의 활성 여부·
// 인력 디렉터리 항목·감사 로그를 한 트랜잭션으로 쓴다. 트랜잭션이 실패하면 먼저 바꾼 Auth를 되돌린다(두 저장소가 어긋나지 않게).
// 관리자 안전장치(B5-015 · A3-016):
//  - 관리자 본인은 끌 수 없다 — 400 `cannot-deactivate-self`(아무것도 읽지 않는다).
//  - 마지막 활성 관리자는 끌 수 없다 — 409 `cannot-remove-last-admin`. 남은 활성 관리자를 대상 문서 쓰기와 같은 트랜잭션에서 센다
//    (`server/access/activeAdmins.ts`) — 두 관리자가 서로를 동시에 꺼도 둘 다 통과하지 않는다.
//  - 경로의 uid가 문서 id 규칙에 맞지 않으면 400 `invalid-uid`(비밀번호 초기화와 같은 검사 — 예전에는 SDK 경로 오류로 500).
// 승인 대기 계정은 켜지 않는다 — 409 `account-pending-approval`(설계 D4-02 ⑤ — 가입 승인 `/approval`로만 켠다). Auth를 바꾸기 전에 한 번,
// 트랜잭션에서 다시 본다(그 사이 승인·거절과 부딪힐 수 있다).
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { getAdminAuth, getAdminDb, requireAdmin } from "@/server/firebase/admin";
import { queueWorkerDirectoryUpdate, queueWorkerNameGateBump } from "@/server/directory/workerDirectory";
import { assertKeepsActiveAdmin } from "@/server/access/activeAdmins";
import { buildUserAdminAuditLog } from "@/domain/audit/auditLog";
import { revertAccountMutation } from "@/domain/admin/accountConsistency";
import { isValidFirestoreDocumentId } from "@/domain/shared/documentId";
import { apiError, apiErrorResponse } from "@/server/http/apiErrorResponse";
import { meterRoute } from "@/server/firebase/readMeter";

/** 트랜잭션 안의 판정이 막은 코드 — Auth를 되돌린 뒤 그대로 알린다. */
const REFUSALS = ["cannot-remove-last-admin", "user-not-found", "account-pending-approval"] as const;

function assertNotPendingActivation(user: Record<string, unknown> | undefined, isActive: boolean) {
  if (isActive && user?.approvalStatus === "pending") throw new Error("account-pending-approval");
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ uid: string }> },
) {
  meterRoute("PATCH /api/admin/users/[uid]/active");
  try {
    const actor = await requireAdmin(request.headers.get("authorization"), { checkRevoked: true });
    const { uid } = await params;
    if (!isValidFirestoreDocumentId(uid)) throw new Error("invalid-uid");
    const { isActive } = await readJsonBody(request);
    if (typeof isActive !== "boolean") {
      return apiError("invalid-active-state");
    }
    // 본인을 끄면 그 자리에서 잠기고, 마지막 관리자였다면 최초 설정도 막혀 콘솔로만 되살린다.
    if (!isActive && uid === actor.uid) throw new Error("cannot-deactivate-self");

    const adminAuth = getAdminAuth();
    const adminDb = getAdminDb();
    const userRef = adminDb.collection("users").doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) throw new Error("user-not-found");
    assertNotPendingActivation(userSnap.data(), isActive);
    const authUser = await adminAuth.getUser(uid);
    await adminAuth.updateUser(uid, { disabled: !isActive });
    const now = new Date().toISOString();
    try {
      await adminDb.runTransaction(async (transaction) => {
        // 대상 문서를 이 트랜잭션에서 다시 읽는다 — 남은 관리자 판정과 쓰기가 같은 시점의 문서를 본다.
        const snap = await transaction.get(userRef);
        const before = snap.data();
        if (!before) throw new Error("user-not-found");
        assertNotPendingActivation(before, isActive);
        const target = { uid, ...before, isActive };
        await assertKeepsActiveAdmin(transaction, adminDb, uid, before, target);
        transaction.update(userRef, { isActive });
        // 비활성화하면 디렉터리에서 빠진다(항목이 null이 되어 키가 삭제된다).
        queueWorkerDirectoryUpdate(transaction, adminDb, uid, target, now);
        // 디렉터리에서 빠지거나 돌아오면 명세의 이름 출처(현재 이름 ↔ 사본)가 바뀐다(설계 D3-04).
        queueWorkerNameGateBump(transaction, adminDb, before, target, now);
        transaction.set(adminDb.collection("auditLogs").doc(), buildUserAdminAuditLog({
          action: "admin.user.active.update",
          actor: { ...actor, role: "admin" },
          target,
          timestamp: now,
        }));
      });
    } catch (error) {
      await revertAccountMutation(error, () => adminAuth.updateUser(uid, { disabled: authUser.disabled }), REFUSALS);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
