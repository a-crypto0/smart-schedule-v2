import { apiErrorResponse } from "@/server/http/apiErrorResponse";
// src/app/api/team-config/route.ts
// 대상자 팀 목록(settings/teamConfig) 저장. 읽기는 클라이언트 SDK(rules에서 활성 사용자 read 허용),
// 쓰기는 이 라우트(admin)만.
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { getAdminDb, requireAdmin } from "@/server/firebase/admin";
import { buildTeamConfigAuditLog } from "@/domain/audit/auditLog";
import { sanitizeTeamList } from "@/domain/team/teamConfig";

export const runtime = "nodejs";

export async function PUT(request: NextRequest) {
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const body = await readJsonBody(request);
    const teams = sanitizeTeamList((body as { teams?: unknown }).teams);

    const db = getAdminDb();
    const now = new Date().toISOString();
    const batch = db.batch();
    batch.set(db.collection("settings").doc("teamConfig"), { teams, updatedAt: now });
    batch.set(db.collection("auditLogs").doc(), buildTeamConfigAuditLog({
      actor: { ...actor, role: "admin" },
      timestamp: now,
      teamCount: teams.length,
    }));
    await batch.commit();

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
