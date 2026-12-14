// src/server/routes/admin/users/[uid].ts
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { FieldValue } from "@/server/firebase/firestore";
import { getAdminAuth, getAdminDb, requireScheduleEditor } from "@/server/firebase/admin";
import { queueWorkerDirectoryUpdate, queueWorkerNameGateBump } from "@/server/directory/workerDirectory";
import { buildUserAdminAuditLog } from "@/domain/audit/auditLog";
import { canStaffManageWorkerAccount, getUserRoles, parseRolesInput, primaryRole } from "@/domain/access/roles";
import { sanitizeMemo, sanitizeOrganizations } from "@/domain/access/accountProfile";
import { configuredTeams, sanitizeTeamList, unlistedTeams } from "@/domain/team/teamConfig";
import { revertAccountMutation } from "@/domain/admin/accountConsistency";
import { isValidFirestoreDocumentId } from "@/domain/shared/documentId";
import { assertKeepsActiveAdmin } from "@/server/access/activeAdmins";
import { readStaffLinkedToWorker } from "@/server/access/staffWorkerLink";
import type { UserRole } from "@/types";
import { meterRoute } from "@/server/firebase/readMeter";

/** 트랜잭션 안의 판정이 막은 코드 — 먼저 바꾼 Auth 표시 이름을 되돌린 뒤 그대로 알린다. */
const REFUSALS = ["cannot-remove-last-admin", "user-not-found", "worker-target-required", "unassigned-client", "invalid-team"] as const;

type AccountUpdate = { name?: string; roles?: string[]; role?: string; teams?: string[]; organizations?: string[]; memo?: string };

/** 본문 → 바꿀 필드. 이름·역할·팀은 관리자만, 소속·메모는 사회복지사도. 본인의 관리자 역할은 뺄 수 없다(읽기 전에 막는다). */
function parseAccountUpdate(
  body: Record<string, unknown>,
  actor: { uid: string; role: "admin" | "staff" },
  uid: string,
): AccountUpdate {
  const update: AccountUpdate = {};
  const isAdminActor = actor.role === "admin";

  if (body.name !== undefined) {
    if (!isAdminActor) throw new Error("admin-required");
    if (typeof body.name !== "string" || body.name.trim().length === 0 || body.name.trim().length > 100) {
      throw new Error("invalid-name");
    }
    update.name = body.name.trim();
  }

  if (body.roles !== undefined) {
    if (!isAdminActor) throw new Error("admin-required");
    const roles = parseRolesInput(body.roles);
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

  // 소속(제공기관)·메모 — 관리자 또는 사회복지사. 값이 오면 정제해 덮어쓴다 — 빈 값은 키를 지운다(`accountWrite`).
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
  return update;
}

/**
 * 바꿀 필드 → users 문서 쓰기. 비운 소속·메모는 `[]`·`""` 대신 키를 지운다(설계 D1-01 — '없음'은 키 삭제 하나로 저장한다.
 * 옛 문서의 `[]`·`""`는 읽는 쪽이 계속 받는다 — `workerDirectoryEntryOf`).
 */
function accountWrite(update: AccountUpdate): Record<string, unknown> {
  const write: Record<string, unknown> = { ...update };
  if (update.organizations?.length === 0) write.organizations = FieldValue.delete();
  if (update.memo === "") write.memo = FieldValue.delete();
  return write;
}

// 이름·역할·팀 = 관리자 전용. 소속·메모 = 관리자 또는 사회복지사(지원인력 대상)도 편집 가능.
// 관리자 역할 빼기(B5-015 · A3-016): 본인은 400 `cannot-remove-own-admin`(읽기 전), 마지막 활성 관리자는 409 `cannot-remove-last-admin` —
// 남은 활성 관리자를 대상 문서 쓰기와 같은 트랜잭션에서 센다(`server/access/activeAdmins.ts`). 경로의 uid 형식이 틀리면 400 `invalid-uid`.
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ uid: string }> },
) {
  meterRoute("PATCH /api/admin/users/[uid]");
  try {
    const actor = await requireScheduleEditor(request.headers.get("authorization"), { checkRevoked: true });
    const isAdminActor = actor.role === "admin";
    const { uid } = await params;
    // 비밀번호 초기화와 같은 검사 — "/"가 든 uid는 Admin SDK 경로 오류로 500이 됐다.
    if (!isValidFirestoreDocumentId(uid)) throw new Error("invalid-uid");
    const body = await readJsonBody(request);

    const update = parseAccountUpdate(body, actor, uid);

    const adminDb = getAdminDb();
    const userRef = adminDb.collection("users").doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) throw new Error("user-not-found");

    const adminAuth = getAdminAuth();
    const authUser = update.name !== undefined ? await adminAuth.getUser(uid) : null;
    if (update.name !== undefined) await adminAuth.updateUser(uid, { displayName: update.name });

    const now = new Date().toISOString();
    try {
      await adminDb.runTransaction(async (transaction) => {
        // 대상 문서를 이 트랜잭션에서 다시 읽는다 — 남은 관리자 판정·사회복지사 대상 판정과 쓰기가 같은 시점의 문서를 본다.
        const snap = await transaction.get(userRef);
        const before = snap.data();
        if (!before) throw new Error("user-not-found");
        // 사회복지사는 지원인력(worker) 계정의 소속·메모만, 그것도 **활성** 담당 대상자를 함께 맡은 인력만 편집 가능 — 비밀번호 재설정과
        // 같은 두 판정이다(계정 모양 `canStaffManageWorkerAccount` · 담당 공유 `readStaffLinkedToWorker`, 설계 D3-05). 메모는 디렉터리로
        // 퍼져 admin·staff·coach가 읽는다(A3-055).
        if (!isAdminActor) {
          if (!canStaffManageWorkerAccount(before as { role?: UserRole; roles?: UserRole[] })) throw new Error("worker-target-required");
          if (!await readStaffLinkedToWorker(adminDb, actor.uid, uid, transaction)) throw new Error("unassigned-client");
        }
        // 팀을 고치는 요청만 팀 목록을 읽는다(+1읽기) — 목록에 없는 새 팀은 400 `invalid-team`, 이미 가진 팀은 그대로 둘 수 있다(설계 D1-03).
        if (update.teams !== undefined) {
          const teamConfig = await transaction.get(adminDb.collection("settings").doc("teamConfig"));
          const kept = Array.isArray(before.teams) ? (before.teams as string[]) : [];
          if (unlistedTeams(update.teams, configuredTeams(teamConfig.data()?.teams), kept).length > 0) {
            throw new Error("invalid-team");
          }
        }
        const target = { uid, ...before, ...update };
        await assertKeepsActiveAdmin(transaction, adminDb, uid, before, target);
        transaction.update(userRef, accountWrite(update));
        queueWorkerDirectoryUpdate(transaction, adminDb, uid, target, now);
        queueWorkerNameGateBump(transaction, adminDb, before, target, now);
        transaction.set(adminDb.collection("auditLogs").doc(), buildUserAdminAuditLog({
          action: "admin.account.update",
          actor,
          target,
          timestamp: now,
          ...(update.roles !== undefined && {
            roles: { before: getUserRoles(before as { role?: UserRole; roles?: UserRole[] }), after: update.roles },
          }),
        }));
      });
    } catch (error) {
      if (authUser && update.name !== undefined) {
        await revertAccountMutation(error, () => adminAuth.updateUser(uid, {
          displayName: authUser.displayName ?? null,
        }), REFUSALS);
      }
      throw error;
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
