// src/server/routes/todos.ts
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { type DocumentData, type Transaction } from "@/server/firebase/firestore";
import { getAdminDb, requireScheduleEditor } from "@/server/firebase/admin";
import { buildTodoAuditLog } from "@/domain/audit/auditLog";
import { isValidDateString, isValidTimeString } from "@/domain/schedule/scheduleMutation";
import { isValidFirestoreDocumentId } from "@/domain/shared/documentId";
import type { Client, Todo } from "@/types";
import { isValidFreeText } from "@/domain/shared/inputLimits";
import { parseIdBatch } from "@/server/http/requestParams";
import { MAX_WRITE_BATCH_ITEMS } from "@/domain/shared/batchLimits";
import { isClientAssignedTo, staffClientMutationError } from "@/domain/access/permissions";
import { meterRoute } from "@/server/firebase/readMeter";
import {
  firstChangedSinceEdit,
  isContentKey,
  todoContentKey,
  writtenTodoContent,
  type TodoWrite,
} from "@/domain/schedule/undoPrecondition";

type TodoInput = TodoWrite & {
  id?: string;
  /** 실행 취소의 전제 — 지금 문서의 사람이 적는 칸 키(`todoContentKey`). 다르면 409 `todo-changed-since-edit`. 고치는 할 일에만 */
  ifCurrent?: string;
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
    (item.visibleToWorkers !== undefined && typeof item.visibleToWorkers !== "boolean") ||
    (item.ifCurrent !== undefined && (!isContentKey(item.ifCurrent) || item.id === undefined))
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
    ...(item.ifCurrent !== undefined && { ifCurrent: item.ifCurrent }),
  };
}

function mapTodoDoc(doc: { id: string; data(): DocumentData | undefined }): Todo {
  return { id: doc.id, ...doc.data() } as Todo;
}

/**
 * 할 일을 **저장할** 대상자 — 사회복지사는 담당 대상자만(센터 공통 할 일은 관리자만). 지운(비활성)·없는 대상자에게 저장하는 것은
 * 여기서가 아니라 뒤의 `invalid-client`가 막는다(관리자 포함 — 이 경로의 계약).
 */
function assertEditorCanWriteTodoTo(
  editor: { uid: string; role: "admin" | "staff" },
  todoClientId: string | null,
  clients: Map<string, Client>,
) {
  if (editor.role === "admin") return;
  if (!todoClientId) throw new Error("unassigned-client");
  const client = clients.get(todoClientId);
  if (!client || !isClientAssignedTo(client, editor.uid)) throw new Error("unassigned-client");
}

/**
 * 이미 있는 할 일을 **옮기거나 지우는** 대상자(할 일에 적힌 대상자) — 사회복지사는 담당인 활성 대상자만. 담당 밖·없는 대상자는
 * `unassigned-client`, 담당인데 지운(비활성) 대상자는 `client-not-found`다(`staffClientMutationError` — 설계 D3-05·사용자 결정 2026-11-25).
 * 관리자는 보지 않는다(지운 대상자의 할 일 정리는 관리자 몫). 완료 표시(`todos/[id]/done.ts`)도 같은 판정이다.
 */
function assertEditorCanMutateExistingTodo(
  editor: { uid: string; role: "admin" | "staff" },
  todoClientId: string | null,
  clients: Map<string, Client>,
) {
  if (editor.role === "admin") return;
  if (!todoClientId) throw new Error("unassigned-client");
  const blocked = staffClientMutationError(editor, clients.get(todoClientId));
  if (blocked) throw new Error(blocked);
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
  meterRoute("POST /api/todos");
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const body = await readJsonBody(request);
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > MAX_WRITE_BATCH_ITEMS) throw new Error("invalid-todo-batch");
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
      // 실행 취소의 전제 — 되돌릴 할 일을 그 사이 누가 고쳤으면(완료 표시 포함) 다른 판정보다 먼저 거부한다.
      const expectations = items.flatMap((item) => {
        const existing = item.id && item.ifCurrent !== undefined ? existingById.get(item.id) : undefined;
        return existing ? [{
          id: existing.id, expected: item.ifCurrent!, current: todoContentKey(existing),
          clientIds: [item.clientId, existing.clientId],
        }] : [];
      });
      if (firstChangedSinceEdit(expectations, editor, clients)) throw new Error("todo-changed-since-edit");

      for (const item of items) {
        const existing = item.id ? existingById.get(item.id) : undefined;
        assertEditorCanWriteTodoTo(editor, item.clientId, clients);
        // 다른 대상자로 옮기면 원래 대상자도 본다. 같은 대상자 그대로 고치면 위 판정과 아래 `invalid-client`가 그 대상자를 본다
        // (지운 대상자에게 저장은 `invalid-client` 그대로).
        if (existing && existing.clientId !== item.clientId) assertEditorCanMutateExistingTodo(editor, existing.clientId, clients);
        const client = item.clientId ? clients.get(item.clientId) : undefined;
        // 활성은 `isActive === true` 하나다 — 필드 없는 옛 문서도 받지 않는다(근무·패턴과 같은 술어, 설계 D3-05).
        if (item.clientId && client?.isActive !== true) throw new Error("invalid-client");

        const ref = item.id ? db.collection("todos").doc(item.id) : db.collection("todos").doc();
        // 사람이 적는 칸(완료 표시·공개 범위를 지금 값으로 채우는 규칙 포함)은 화면이 실행 취소 전제를 세는 함수와 같다.
        const data = {
          ...writtenTodoContent(item, existing),
          clientName: client?.name ?? "",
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
  meterRoute("DELETE /api/todos");
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const body = await readJsonBody(request);
    const ids = parseIdBatch(body, "invalid-todo-batch", isValidFirestoreDocumentId);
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
        assertEditorCanMutateExistingTodo(editor, todo.clientId, clients);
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
