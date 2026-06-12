import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb, requireAdmin } from "@/lib/firebase-admin";
import { buildUserAdminAuditLog } from "@/utils/auditLog";
import { normalizeRoles, primaryRole } from "@/utils/roles";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const { loginId, password, name, role, roles: rawRoles } = await request.json();

    // roles 배열 우선, 없으면 레거시 단일 role을 사용
    const roles = normalizeRoles(rawRoles ?? role);

    if (!loginId || !password || !name || roles.length === 0) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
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
      role: primaryRole({ roles })!, // 대표 역할(표시/하위호환)
      roles,
      email,
      isActive: true,
      mustChangePassword: true, // 관리자가 설정한 비밀번호는 임시 — 첫 로그인 시 변경 강제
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
