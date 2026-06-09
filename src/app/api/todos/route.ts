import { NextRequest, NextResponse } from "next/server";
import { type DocumentData, type Transaction } from "firebase-admin/firestore";
import { getAdminDb, requireScheduleEditor } from "@/lib/firebase-admin";
import { buildTodoAuditLog } from "@/utils/auditLog";
import { isValidDateString, isValidFirestoreDocumentId, isValidTimeString } from "@/utils/scheduleMutation";
import type { Client, Todo } from "@/types";

export const runtime = "nodejs";

type TodoInput = Pick<Todo, "date" | "clientId" | "content"> & {
  id?: string;
  isDone?: boolean;
  startTime?: string;
  endTime?: string;
};

function validateTodoInput(value: unknown): TodoInput {
  const item = value as Partial<TodoInput>;
  if (
    !item ||
    typeof item.date !== "string" ||
    !isValidDateString(item.date) ||
    !(item.clientId === null || (typeof item.clientId === "string" && isValidFirestoreDocumentId(item.clientId))) ||
    typeof item.content !== "string" ||
    item.content.trim().length === 0 ||
    (item.id !== undefined && (typeof item.id !== "string" || !isValidFirestoreDocumentId(item.id))) ||
    (item.isDone !== undefined && typeof item.isDone !== "boolean") ||
    (item.startTime !== undefined && (typeof item.startTime !== "string" || !isValidTimeString(item.startTime))) ||
    (item.endTime !== undefined && (typeof item.endTime !== "string" || !isValidTimeString(item.endTime)))
  ) {
    throw new Error("invalid-todo-input");
  }
  if ((item.startTime === undefined) !== (item.endTime === undefined)) throw new Error("invalid-todo-input");
  if (item.startTime && item.endTime && item.startTime >= item.endTime) throw new Error("invalid-time-range");

  return {
    ...(typeof item.id === "string" && { id: item.id }),
    date: item.date,
    clientId: item.clientId,
    content: item.content.trim(),
    ...(typeof item.isDone === "boolean" && { isDone: item.isDone }),
    ...(item.startTime && item.endTime && { startTime: item.startTime, endTime: item.endTime }),
  };
}

function mapTodoDoc(doc: { id: string; data(): DocumentData | undefined }): Todo {
  return { id: doc.id, ...doc.data() } as Todo;
}

function assertEditorCanMutateTodo(
  editor: { uid: string; role: "admin" | "staff" },
  todoClientId: string | null,
  clients: Map<string, Client>,
) {
  if (editor.role === "admin") return;
  if (!todoClientId) throw new Error("unassigned-client");
  const client = clients.get(todoClientId);
  if (!client?.assignedStaffIds?.includes(editor.uid)) throw new Error("unassigned-client");
}

async function loadClients(
  transaction: Transaction,
  clientIds: Set<string>,
): Promise<Map<string, Client>> {
  const db = getAdminDb();
  const refs = [...clientIds].map((id) => db.collection("clients").doc(id));
  const snaps = refs.length ? await transaction.getAll(...refs) : [];
  return new Map(snaps
    .filter((snap) => snap.exists)
    .map((snap) => [snap.id, { id: snap.id, ...snap.data() } as Client]));
}

function statusFor(message: string): number {
  if (message === "missing-token") return 401;
  if (message === "editor-required" || message === "active-user-required" || message === "unassigned-client") return 403;
  if (message === "todo-not-found") return 404;
  if (message.startsWith("invalid-")) return 400;
  return 500;
}

export async function POST(request: NextRequest) {
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const body = await request.json();
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > 200) throw new Error("invalid-todo-batch");
    const items: TodoInput[] = rawItems.map(validateTodoInput);
    const db = getAdminDb();
    const now = new Date().toISOString();

    await db.runTransaction(async (transaction) => {
      const updateRefs = items
        .filter((item): item is TodoInput & { id: string } => Boolean(item.id))
        .map((item) => db.collection("todos").doc(item.id));
      const updateSnaps = updateRefs.length ? await transaction.getAll(...updateRefs) : [];
      if (updateSnaps.some((snap) => !snap.exists)) throw new Error("todo-not-found");
      const existingById = new Map(updateSnaps.map((snap) => [snap.id, mapTodoDoc(snap)]));

      const clientIds = new Set<string>();
      items.forEach((item) => { if (item.clientId) clientIds.add(item.clientId); });
      existingById.forEach((todo) => { if (todo.clientId) clientIds.add(todo.clientId); });
      const clients = await loadClients(transaction, clientIds);

      for (const item of items) {
        const existing = item.id ? existingById.get(item.id) : undefined;
        assertEditorCanMutateTodo(editor, item.clientId, clients);
        if (existing) assertEditorCanMutateTodo(editor, existing.clientId, clients);
        const client = item.clientId ? clients.get(item.clientId) : undefined;
        if (item.clientId && (!client || client.isActive === false)) throw new Error("invalid-client");

        const ref = item.id ? db.collection("todos").doc(item.id) : db.collection("todos").doc();
        const data = {
          date: item.date,
          clientId: item.clientId,
          clientName: client?.name ?? "",
          content: item.content,
          isDone: item.isDone ?? existing?.isDone ?? false,
          ...(item.startTime && item.endTime && { startTime: item.startTime, endTime: item.endTime }),
          createdBy: existing?.createdBy ?? editor.uid,
          updatedBy: editor.uid,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        };
        transaction.set(ref, data);
        transaction.set(db.collection("auditLogs").doc(), buildTodoAuditLog({
          action: existing ? "todo.update" : "todo.create",
          actor: editor,
          todo: { id: ref.id, ...data },
          timestamp: now,
        }));
      }
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: statusFor(message) });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const body = await request.json();
    const rawIds: unknown[] = Array.isArray(body.ids) ? body.ids : [];
    const ids = rawIds.filter((id): id is string => typeof id === "string");
    if (ids.length !== rawIds.length || ids.length === 0 || ids.length > 200 || ids.some((id) => !isValidFirestoreDocumentId(id))) {
      throw new Error("invalid-todo-batch");
    }
    const db = getAdminDb();
    const now = new Date().toISOString();

    await db.runTransaction(async (transaction) => {
      const refs = ids.map((id) => db.collection("todos").doc(id));
      const snaps = await transaction.getAll(...refs);
      if (snaps.some((snap) => !snap.exists)) throw new Error("todo-not-found");
      const todos = snaps.map(mapTodoDoc);
      const clientIds = new Set(todos.flatMap((todo) => todo.clientId ? [todo.clientId] : []));
      const clients = await loadClients(transaction, clientIds);

      todos.forEach((todo, index) => {
        assertEditorCanMutateTodo(editor, todo.clientId, clients);
        transaction.delete(refs[index]);
        transaction.set(db.collection("auditLogs").doc(), buildTodoAuditLog({
          action: "todo.delete",
          actor: editor,
          todo,
          timestamp: now,
        }));
      });
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: statusFor(message) });
  }
}
