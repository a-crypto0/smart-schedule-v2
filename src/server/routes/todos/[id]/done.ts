// src/server/routes/todos/[id]/done.ts
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { getAdminDb, requireScheduleEditor } from "@/server/firebase/admin";
import { buildTodoAuditLog } from "@/domain/audit/auditLog";
import { staffClientMutationError } from "@/domain/access/permissions";
import { isValidFirestoreDocumentId } from "@/domain/shared/documentId";
import type { Client, Todo } from "@/types";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { meterRoute } from "@/server/firebase/readMeter";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  meterRoute("PATCH /api/todos/[id]/done");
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
        // 지운(비활성)·없는 대상자는 담당 여부보다 먼저 `client-not-found` — 사회복지사에게는 없는 대상자다(사용자 결정 2026-11-25).
        const blocked = staffClientMutationError(editor, clientSnap.exists ? clientSnap.data() as Client : undefined);
        if (blocked) throw new Error(blocked);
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
