// src/server/routes/account/password.ts
// 본인 비밀번호 변경 — 관리자가 정한 임시 비밀번호를 처음 바꾸는 경로(강제 변경 화면).
//
// 이 경로만 `mustChangePassword` 계정을 통과시킨다(그 화면이 부르는 서버 API가 이것뿐이다).
// 현재 비밀번호를 묻지 않으므로 대신 **최근 로그인**(`auth_time` 10분 이내)을 요구하고, 토큰 폐기도
// Auth 백엔드에 확인한다 — 열어 둔 탭이나 재설정 전에 받은 토큰으로 남이 비밀번호를 바꾸지 못하게(B5-005).
import { apiError, apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { getAdminAuth, getAdminDb, requireActiveUser } from "@/server/firebase/admin";
import { consumeScopedRateLimit } from "@/server/security/rateLimit";
import { buildUserAdminAuditLog } from "@/domain/audit/auditLog";
import { isRecentLogin, RECENT_LOGIN_REQUIRED_MESSAGE } from "@/domain/access/recentLogin";
import { isValidPasswordLength } from "@/domain/access/signup";
import { meterRoute } from "@/server/firebase/readMeter";

export async function POST(request: NextRequest) {
  meterRoute("POST /api/account/password");
  try {
    const user = await requireActiveUser(request.headers.get("authorization"), {
      allowMustChangePassword: true,
      checkRevoked: true,
    });
    if (!isRecentLogin(user.authTime, Date.now())) {
      return apiError("recent-login-required", undefined, { message: RECENT_LOGIN_REQUIRED_MESSAGE });
    }
    const { newPassword } = await readJsonBody(request);

    if (typeof newPassword !== "string" || !isValidPasswordLength(newPassword)) {
      throw new Error("invalid-password");
    }

    const adminAuth = getAdminAuth();
    const adminDb = getAdminDb();
    await consumeScopedRateLimit(adminDb, "password-change", user.uid, new Date().toISOString(), { maxAttempts: 5 });
    // Auth를 먼저 바꾸는 순서는 그대로 둔다 — 기록을 먼저 쓰면 Auth가 거부했을 때 임시 표시만 꺼진 계정이 남는다(D10-05).
    await adminAuth.updateUser(user.uid, { password: newPassword });

    const commitRecord = () => {
      const batch = adminDb.batch();
      batch.update(adminDb.collection("users").doc(user.uid), { mustChangePassword: false });
      batch.set(adminDb.collection("auditLogs").doc(), buildUserAdminAuditLog({
        action: "account.password.change",
        actor: { uid: user.uid, name: user.name, role: user.role },
        target: { uid: user.uid, name: user.name, role: user.role },
        timestamp: new Date().toISOString(),
      }));
      return batch.commit();
    };
    try {
      await commitRecord();
    } catch (firstError) {
      console.warn("[account/password] record commit failed, retrying once", firstError);
      try {
        await commitRecord();
      } catch (secondError) {
        // 비밀번호는 이미 바뀌었다 — 화면은 새 비밀번호로 다시 로그인하고, 임시 표시가 남았으면 한 번 더 바꾸게 된다(E69).
        console.error("[account/password] record commit failed after password change", secondError);
        return apiError("password-changed-record-failed");
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
