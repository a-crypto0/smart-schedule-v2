import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { getAdminAuth, getAdminDb, requireScheduleEditor } from "@/server/firebase/admin";
import { queueWorkerDirectoryUpdate } from "@/server/directory/workerDirectory";
import { buildUserAdminAuditLog } from "@/domain/audit/auditLog";
import { canStaffManageWorkerAccount, normalizeRoles, primaryRole } from "@/domain/access/roles";
import { sanitizeMemo, sanitizeOrganizations } from "@/domain/access/accountProfile";
import { sanitizeTeamList } from "@/domain/team/teamConfig";
import { compensateAccountMutation } from "@/domain/admin/accountConsistency";
import type { UserRole } from "@/types";

export const runtime = "nodejs";

// 이름·역할·팀 = 관리자 전용. 소속·메모 = 관리자 또는 사회복지사(지원인력 대상)도 편집 가능.
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ uid: string }> },
) {
  try {
    const actor = await requireScheduleEditor(request.headers.get("authorization"), { checkRevoked: true });
    const isAdminActor = actor.role === "admin";
    const { uid } = await params;
    const body = await readJsonBody(request);

    const update: { name?: string; roles?: string[]; role?: string; teams?: string[]; organizations?: string[]; memo?: string } = {};

    if (body.name !== undefined) {
      if (!isAdminActor) throw new Error("admin-required");
      if (typeof body.name !== "string" || body.name.trim().length === 0 || body.name.trim().length > 100) {
        throw new Error("invalid-name");
      }
      update.name = body.name.trim();
    }

    if (body.roles !== undefined) {
      if (!isAdminActor) throw new Error("admin-required");
      const roles = normalizeRoles(body.roles);
      if (roles.length === 0) throw new Error("invalid-roles");
      // 관리자 본인의 관리자 역할 제거 방지 (셀프 락아웃 방지)
      if (uid === actor.uid && !roles.includes("admin")) throw new Error("cannot-remove-own-admin");
      update.roles = roles;
      update.role = primaryRole({ roles })!;
    }

    // 사회복지사 팀 — 관리자 전용.
    if (body.teams !== undefined) {
      if (!isAdminActor) throw new Error("admin-required");
      update.teams = sanitizeTeamList(body.teams);
    }

    // 소속(제공기관)·메모 — 관리자 또는 사회복지사. 값이 오면 정제해 덮어씀(빈 값이면 초기화).
    if (body.organizations !== undefined) {
      update.organizations = sanitizeOrganizations(body.organizations);
    }
    if (body.memo !== undefined) {
      update.memo = sanitizeMemo(body.memo);
    }

    if (
      update.name === undefined
      && update.roles === undefined
      && update.teams === undefined
      && update.organizations === undefined
      && update.memo === undefined
    ) {
      throw new Error("invalid-empty-update");
    }

    const adminDb = getAdminDb();
    const userRef = adminDb.collection("users").doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) throw new Error("user-not-found");

    // 사회복지사는 지원인력(worker) 계정의 소속·메모만 편집 가능. 다른 역할을 겸한 계정은
    // 비밀번호 재설정과 같은 기준으로 제외한다 — 메모는 디렉터리로 퍼진다(A3-055).
    if (!isAdminActor && !canStaffManageWorkerAccount(userSnap.data() as { role?: UserRole; roles?: UserRole[] })) {
      throw new Error("worker-target-required");
    }

    const adminAuth = getAdminAuth();
    const authUser = update.name !== undefined ? await adminAuth.getUser(uid) : null;
    if (update.name !== undefined) await adminAuth.updateUser(uid, { displayName: update.name });

    const now = new Date().toISOString();
    const target = { uid, ...userSnap.data(), ...update };
    const batch = adminDb.batch();
    batch.update(userRef, update);
    queueWorkerDirectoryUpdate(batch, adminDb, uid, target, now);
    batch.set(adminDb.collection("auditLogs").doc(), buildUserAdminAuditLog({
      action: "admin.account.update",
      actor,
      target,
      timestamp: now,
    }));
    try {
      await batch.commit();
    } catch (error) {
      if (authUser && update.name !== undefined) {
        await compensateAccountMutation(error, () => adminAuth.updateUser(uid, {
          displayName: authUser.displayName ?? null,
        }));
      }
      throw error;
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
