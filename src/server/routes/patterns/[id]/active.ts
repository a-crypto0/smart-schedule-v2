// src/server/routes/patterns/[id]/active.ts
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { getAdminDb, requireScheduleEditor } from "@/server/firebase/admin";
import { buildPatternAuditLog } from "@/domain/audit/auditLog";
import { isValidFirestoreDocumentId } from "@/domain/shared/documentId";
import { staffClientMutationError } from "@/domain/access/permissions";
import type { Client, Pattern } from "@/types";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { meterRoute } from "@/server/firebase/readMeter";

/**
 * 패턴 끄기·켜기 — 사회복지사는 근무·할 일과 같은 판정(`staffClientMutationError` — 범위 밖 403, 지운 담당 대상자 404). 끄기는 지운 대상자의
 * 패턴도 된다(관리자 — 정리, A3-028). 켜기는 그 대상자에게 저장하는 것이라 활성 대상자만(누구나 400 `invalid-client`, 패턴 저장과 같은 술어).
 */
function assertEditorCanToggle(editor: { uid: string; role: "admin" | "staff" }, client: Client | undefined, isActive: boolean) {
  const blocked = staffClientMutationError(editor, client);
  if (blocked === "unassigned-client") throw new Error(blocked);
  if (isActive && client?.isActive !== true) throw new Error("invalid-client");
  if (blocked) throw new Error(blocked);
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  meterRoute("PATCH /api/patterns/[id]/active");
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const { id } = await params;
    const { isActive } = await readJsonBody(request);
    if (!isValidFirestoreDocumentId(id) || typeof isActive !== "boolean") {
      throw new Error("invalid-pattern-input");
    }

    const db = getAdminDb();
    const now = new Date().toISOString();
    await db.runTransaction(async (transaction) => {
      const ref = db.collection("patterns").doc(id);
      const snap = await transaction.get(ref);
      if (!snap.exists) throw new Error("pattern-not-found");

      const pattern = { id: snap.id, ...snap.data() } as Pattern;
      const clientSnap = await transaction.get(db.collection("clients").doc(pattern.clientId));
      const client = clientSnap.exists
        ? { id: clientSnap.id, ...clientSnap.data() } as Client
        : undefined;
      assertEditorCanToggle(editor, client, isActive);

      const updated = {
        ...pattern,
        isActive,
        updatedAt: now,
      };
      transaction.update(ref, { isActive, updatedAt: now });
      transaction.set(db.collection("auditLogs").doc(), buildPatternAuditLog({
        action: "pattern.update",
        actor: editor,
        pattern: updated,
        timestamp: now,
      }));
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
