// src/server/routes/patterns/[id]/active.ts
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { getAdminDb, requireScheduleEditor } from "@/server/firebase/admin";
import { buildPatternAuditLog } from "@/domain/audit/auditLog";
import { isValidFirestoreDocumentId } from "@/domain/shared/documentId";
import type { Client, Pattern } from "@/types";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";

function assertEditorClient(editor: { uid: string; role: "admin" | "staff" }, client: Client | undefined) {
  if (!client || client.isActive === false) throw new Error("invalid-client");
  if (editor.role === "staff" && !client.assignedStaffIds?.includes(editor.uid)) {
    throw new Error("unassigned-client");
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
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
      assertEditorClient(editor, client);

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
