import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { getAdminDb, requireScheduleEditor } from "@/server/firebase/admin";
import { buildTodoAuditLog } from "@/domain/audit/auditLog";
import { isValidFirestoreDocumentId } from "@/domain/schedule/scheduleMutation";
import type { Client, Todo } from "@/types";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";

export const runtime = "nodejs";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const { id } = await params;
    const { isDone } = await readJsonBody(request);
    if (!isValidFirestoreDocumentId(id) || typeof isDone !== "boolean") throw new Error("invalid-todo-input");

    const db = getAdminDb();
    const now = new Date().toISOString();
    await db.runTransaction(async (transaction) => {
      const ref = db.collection("todos").doc(id);
      const snap = await transaction.get(ref);
      if (!snap.exists) throw new Error("todo-not-found");
      const todo = { id: snap.id, ...snap.data() } as Todo;
      if (editor.role === "staff") {
        if (!todo.clientId) throw new Error("unassigned-client");
        const clientSnap = await transaction.get(db.collection("clients").doc(todo.clientId));
        const client = { id: clientSnap.id, ...clientSnap.data() } as Client;
        if (!client.assignedStaffIds?.includes(editor.uid)) throw new Error("unassigned-client");
      }

      const updated = {
        ...todo,
        isDone,
        updatedBy: editor.uid,
        updatedAt: now,
      };
      transaction.update(ref, {
        isDone,
        updatedBy: editor.uid,
        updatedAt: now,
      });
      transaction.set(db.collection("auditLogs").doc(), buildTodoAuditLog({
        action: "todo.update",
        actor: editor,
        todo: updated,
        timestamp: now,
      }));
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
