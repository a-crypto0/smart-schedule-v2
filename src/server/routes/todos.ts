import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { type DocumentData, type Transaction } from "@/server/firebase/firestore";
import { getAdminDb, requireScheduleEditor } from "@/server/firebase/admin";
import { buildTodoAuditLog } from "@/domain/audit/auditLog";
import { isValidDateString, isValidFirestoreDocumentId, isValidTimeString } from "@/domain/schedule/scheduleMutation";
import type { Client, Todo } from "@/types";
import { isValidFreeText } from "@/domain/shared/inputLimits";

export const runtime = "nodejs";

type TodoInput = Pick<Todo, "date" | "clientId" | "content"> & {
  id?: string;
  isDone?: boolean;
  startTime?: string;
  endTime?: string;
  /** 담당 지원인력에게도 보이기(B5-013). 빠지면 수정은 기존 값, 새 할 일은 false(사회복지사만). */
  visibleToWorkers?: boolean;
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
    !isValidFreeText(item.content) ||
    (item.id !== undefined && (typeof item.id !== "string" || !isValidFirestoreDocumentId(item.id))) ||
    (item.isDone !== undefined && typeof item.isDone !== "boolean") ||
    (item.startTime !== undefined && (typeof item.startTime !== "string" || !isValidTimeString(item.startTime))) ||
    (item.endTime !== undefined && (typeof item.endTime !== "string" || !isValidTimeString(item.endTime))) ||
    (item.visibleToWorkers !== undefined && typeof item.visibleToWorkers !== "boolean")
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
    ...(typeof item.visibleToWorkers === "boolean" && { visibleToWorkers: item.visibleToWorkers }),
  };
}

/**
 * 저장할 공개 범위(B5-013). 문서를 통째로 바꾸므로(`transaction.set`) 값을 늘 적는다.
 * - 요청에 없으면 수정은 기존 값을 지킨다 — 끌어 옮기기처럼 필드를 모르는 경로가 공개를 조용히 닫거나 열지 않게.
 * - 기본은 false(사회복지사만). 필드가 없던 기존 할 일도 false다.
 * - 센터 공통(대상자 없음) 할 일은 지원인력이 볼 길이 없으므로(rules) 늘 false로 둔다.
 */
function resolveVisibleToWorkers(item: TodoInput, existing: Todo | undefined): boolean {
  if (!item.clientId) return false;
  return item.visibleToWorkers ?? (existing?.visibleToWorkers === true);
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

export async function POST(request: NextRequest) {
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const body = await readJsonBody(request);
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
          visibleToWorkers: resolveVisibleToWorkers(item, existing),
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
    return apiErrorResponse(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const body = await readJsonBody(request);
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
    return apiErrorResponse(error);
  }
}
