import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, requireScheduleEditor } from "@/lib/firebase-admin";
import { buildPatternAuditLog } from "@/utils/auditLog";
import { isValidFirestoreDocumentId } from "@/utils/scheduleMutation";
import type { Client, Pattern } from "@/types";

export const runtime = "nodejs";

function assertEditorClient(editor: { uid: string; role: "admin" | "staff" }, client: Client | undefined) {
  if (!client || client.isActive === false) throw new Error("invalid-client");
  if (editor.role === "staff" && !client.assignedStaffIds?.includes(editor.uid)) {
    throw new Error("unassigned-client");
  }
}

function statusFor(message: string): number {
  if (message === "missing-token") return 401;
  if (message === "editor-required" || message === "active-user-required" || message === "unassigned-client") return 403;
  if (message === "pattern-not-found") return 404;
  if (message.startsWith("invalid-")) return 400;
  return 500;
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const { id } = await params;
    const { isActive } = await request.json();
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
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: statusFor(message) });
  }
}
