// src/server/routes/admin/reset-password.ts
import { apiError, apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { randomInt } from "node:crypto";
import { getAdminAuth, getAdminDb, requireScheduleEditor } from "@/server/firebase/admin";
import { consumeScopedRateLimit } from "@/server/security/rateLimit";
import { buildUserAdminAuditLog } from "@/domain/audit/auditLog";
import { canStaffManageWorkerAccount } from "@/domain/access/roles";
import { FieldValue } from "@/server/firebase/firestore";
import { compensateAccountMutation } from "@/domain/admin/accountConsistency";
import type { UserRole } from "@/types";
import { isValidFirestoreDocumentId } from "@/domain/shared/documentId";

function generateTempPassword(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*";
  let password = "";
  for (let i = 0; i < 16; i++) password += chars.charAt(randomInt(chars.length));
  return password;
}

export async function POST(request: NextRequest) {
  try {
    // 관리자 또는 사회복지사(본인 담당 지원인력 한정)
    const actor = await requireScheduleEditor(request.headers.get("authorization"), { checkRevoked: true });
    const { uid } = await readJsonBody(request);
    // 형식 검증이 없으면 "/"가 든 uid가 Admin SDK 경로 오류를 일으켜 400 대신 500이 나간다.
    if (typeof uid !== "string" || !isValidFirestoreDocumentId(uid)) {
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

    // 사회복지사는 지원인력(worker) 계정 중 본인 담당 대상자를 공유하는 인력만 재설정 가능.
    // 다른 역할(admin·staff·coach)을 겸한 worker는 제외 — 응답의 임시 비밀번호로 로그인하면 겸한
    // 역할의 권한을 얻는다(관리자 탈취 A3-001, 주거코치의 전 대상자 검색·근무 열람).
    if (actor.role !== "admin") {
      const target = userSnap.data() as { role?: UserRole; roles?: UserRole[] };
      if (!canStaffManageWorkerAccount(target)) return apiError("worker-target-required", 403);
      const myClients = await adminDb.collection("clients")
        .where("assignedStaffIds", "array-contains", actor.uid).get();
      const connected = myClients.docs.some((d) => ((d.data().assignedStaffIds as string[] | undefined) ?? []).includes(uid));
      if (!connected) return apiError("unassigned-client", 403);
    }

    const now = new Date().toISOString();
    const batch = adminDb.batch();
    const auditRef = adminDb.collection("auditLogs").doc();
    // 재설정한 비밀번호도 임시 — 사용자가 다시 로그인하면 변경 강제
    batch.update(userRef, { mustChangePassword: true });
    batch.set(auditRef, buildUserAdminAuditLog({
      action: "admin.password.reset",
      actor,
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

    // 다른 기기에 남은 기존 세션을 끊는다(재설정이 탈취 의심 때문일 수 있다).
    // 비밀번호는 이미 바뀌었고 옛 값으로 되돌릴 수 없으므로, 실패해도 임시 비밀번호는 돌려준다 —
    // 여기서 실패로 끝내면 아무도 새 비밀번호를 모르는 계정이 남는다. 대신 기록은 남긴다.
    try {
      await adminAuth.revokeRefreshTokens(uid);
    } catch (error) {
      console.error("Password reset succeeded but revoking sessions failed", { uid, error });
    }

    return NextResponse.json({ success: true, newPassword });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
