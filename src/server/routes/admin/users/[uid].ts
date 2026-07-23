import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { getAdminAuth, getAdminDb, requireAdmin } from "@/server/firebase/admin";
import { buildUserAdminAuditLog } from "@/domain/audit/auditLog";
import { normalizeRoles, primaryRole } from "@/domain/access/roles";
import { sanitizeMemo, sanitizeOrganizations } from "@/domain/access/accountProfile";
import { compensateAccountMutation } from "@/domain/admin/accountConsistency";

export const runtime = "nodejs";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ uid: string }> },
) {
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const { uid } = await params;
    const body = await readJsonBody(request);

    const update: { name?: string; roles?: string[]; role?: string; organizations?: string[]; memo?: string } = {};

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

    // 소속(제공기관)·메모 — 값이 오면 정제해 덮어씀(빈 값이면 초기화).
    if (body.organizations !== undefined) {
      update.organizations = sanitizeOrganizations(body.organizations);
    }
    if (body.memo !== undefined) {
      update.memo = sanitizeMemo(body.memo);
    }

    if (
      update.name === undefined
      && update.roles === undefined
      && update.organizations === undefined
      && update.memo === undefined
    ) {
      throw new Error("invalid-empty-update");
    }

    const adminDb = getAdminDb();
    const userRef = adminDb.collection("users").doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) throw new Error("user-not-found");

    const adminAuth = getAdminAuth();
    const authUser = update.name !== undefined ? await adminAuth.getUser(uid) : null;
    if (update.name !== undefined) await adminAuth.updateUser(uid, { displayName: update.name });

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
