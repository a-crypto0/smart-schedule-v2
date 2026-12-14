// src/server/routes/admin/accounts.ts
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { getAdminAuth, getAdminDb, requireAdmin } from "@/server/firebase/admin";
import { isEmailAlreadyExists } from "@/server/firebase/authErrors";
import { queueWorkerDirectoryUpdate } from "@/server/directory/workerDirectory";
import { consumeScopedRateLimit } from "@/server/security/rateLimit";
import { buildUserAdminAuditLog } from "@/domain/audit/auditLog";
import { parseRolesInput, primaryRole } from "@/domain/access/roles";
import { sanitizeMemo, sanitizeOrganizations } from "@/domain/access/accountProfile";
import {
  compensateAccountMutation,
  findAccountConsistencyIssues,
} from "@/domain/admin/accountConsistency";
import { validateSignupInput } from "@/domain/access/signup";
import { meterRoute } from "@/server/firebase/readMeter";

export async function GET(request: NextRequest) {
  meterRoute("GET /api/admin/accounts");
  try {
    await requireAdmin(request.headers.get("authorization"), { checkRevoked: true });
    const adminAuth = getAdminAuth();
    const authAccounts = [];
    let pageToken: string | undefined;
    do {
      const page = await adminAuth.listUsers(1000, pageToken);
      authAccounts.push(...page.users.map((user) => ({
        uid: user.uid,
        disabled: user.disabled,
        ...(user.displayName && { displayName: user.displayName }),
      })));
      pageToken = page.pageToken;
    } while (pageToken);

    const userSnap = await getAdminDb().collection("users").get();
    const firestoreAccounts = userSnap.docs.map((doc) => ({
      uid: doc.id,
      isActive: doc.data().isActive,
      name: doc.data().name,
    }));
    const issues = findAccountConsistencyIssues(authAccounts, firestoreAccounts);
    return NextResponse.json({ consistent: issues.length === 0, issues });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  meterRoute("POST /api/admin/accounts");
  try {
    const actor = await requireAdmin(request.headers.get("authorization"), { checkRevoked: true });
    const body = await readJsonBody(request);
    const { loginId, password, name } = validateSignupInput(body);
    // 역할은 `roles`로만 받는다 — 예전의 단일 `role` 입력 호환은 저장소 안 호출처(계정 추가 화면·CSV)가
    // 모두 `roles`를 보내 지웠다(B2-012; role smoke는 빈 본문이라 전후 모두 400). `role`만 보내면 아래에서
    // 400 `invalid-roles`. 모르는 역할이 섞여도 400이다.
    const roles = parseRolesInput(body.roles);

    // 소속(제공기관)·메모 — 지원인력 부가 정보. 비어 있으면 문서에서 생략.
    const organizations = sanitizeOrganizations(body.organizations);
    const memo = sanitizeMemo(body.memo);

    const adminAuth = getAdminAuth();
    const adminDb = getAdminDb();
    // CSV 일괄 생성(건당 1호출·순차)을 막지 않는 넉넉한 상한 — 폭주 스크립트만 차단.
    await consumeScopedRateLimit(adminDb, "account-create", actor.uid, new Date().toISOString(), { maxAttempts: 120 });
    const email = `${loginId}@center.local`;
    // 같은 아이디는 코드로 바꿔 던진다 — 오류 원문은 응답에 싣지 않으므로(B5-017) 그대로 두면
    // 가장 흔한 실패가 설명 없는 500이 되어 관리자가 같은 아이디로 다시 시도한다(가입과 같은 409 계약).
    const credential = await adminAuth.createUser({ email, password, displayName: name, disabled: false })
      .catch((error: unknown) => {
        if (isEmailAlreadyExists(error)) throw new Error("login-id-taken");
        throw error;
      });
    const now = new Date().toISOString();
    const userData = {
      uid: credential.uid,
      loginId,
      name,
      role: primaryRole({ roles })!, // 대표 역할(표시/하위호환)
      roles,
      email,
      isActive: true,
      mustChangePassword: true, // 관리자가 설정한 비밀번호는 임시 — 첫 로그인 시 변경 강제
      ...(organizations.length > 0 && { organizations }),
      ...(memo && { memo }),
      createdAt: now,
    };
    const batch = adminDb.batch();
    batch.set(adminDb.collection("users").doc(credential.uid), userData);
    queueWorkerDirectoryUpdate(batch, adminDb, credential.uid, userData, now);
    batch.set(adminDb.collection("auditLogs").doc(), buildUserAdminAuditLog({
      action: "admin.account.create",
      actor: { ...actor, role: "admin" },
      target: userData,
      timestamp: now,
    }));
    try {
      await batch.commit();
    } catch (error) {
      await compensateAccountMutation(error, () => adminAuth.deleteUser(credential.uid));
    }

    return NextResponse.json({ success: true, uid: credential.uid });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
