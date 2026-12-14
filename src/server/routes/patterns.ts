// src/server/routes/patterns.ts
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { type DocumentData, type Transaction } from "@/server/firebase/firestore";
import { getAdminDb, requireScheduleEditor } from "@/server/firebase/admin";
import { buildPatternAuditLog } from "@/domain/audit/auditLog";
import { hasRole } from "@/domain/access/roles";
import {
  isConsistentTimeRange,
  isValidTimeString,
} from "@/domain/schedule/scheduleMutation";
import { isValidFirestoreDocumentId } from "@/domain/shared/documentId";
import { isClientAssignedTo, staffClientMutationError } from "@/domain/access/permissions";
import type { Client, Pattern } from "@/types";
import { isValidFreeText } from "@/domain/shared/inputLimits";
import { isPatternHolidayPolicy, resolvePatternHolidayPolicy } from "@/domain/voucher/patternHolidayPolicy";
import { parseIdBatch } from "@/server/http/requestParams";
import { MAX_WRITE_BATCH_ITEMS } from "@/domain/shared/batchLimits";
import { isServiceName } from "@/domain/service/serviceRegistry";
import { meterRoute } from "@/server/firebase/readMeter";

type PatternInput = Pick<Pattern,
  "clientId" | "dayOfWeek" | "service" | "workerId" | "startTime" | "endTime" | "skipHolidays" | "note" | "isActive"
> & {
  id?: string;
  isOvernightEnd?: boolean;
  holidayPolicy?: Pattern["holidayPolicy"];
};

function validatePatternInput(value: unknown): PatternInput {
  const item = value as Partial<PatternInput>;
  if (
    !item ||
    typeof item.clientId !== "string" ||
    !isValidFirestoreDocumentId(item.clientId) ||
    !Array.isArray(item.dayOfWeek) ||
    item.dayOfWeek.length === 0 ||
    item.dayOfWeek.some((day) => typeof day !== "number" || day < 0 || day > 6 || !Number.isInteger(day)) ||
    typeof item.service !== "string" ||
    !isServiceName(item.service) ||
    typeof item.workerId !== "string" ||
    !isValidFirestoreDocumentId(item.workerId) ||
    typeof item.startTime !== "string" ||
    !isValidTimeString(item.startTime) ||
    typeof item.endTime !== "string" ||
    !isValidTimeString(item.endTime) ||
    // 공휴일 처리는 `holidayPolicy`로 받는다 — 옛 화면(열어 둔 탭)이 보내는 `skipHolidays`만 와도 받아 `holidayPolicy`로 바꿔 쓴다.
    (item.holidayPolicy === undefined && typeof item.skipHolidays !== "boolean") ||
    (item.skipHolidays !== undefined && typeof item.skipHolidays !== "boolean") ||
    (item.holidayPolicy !== undefined && !isPatternHolidayPolicy(item.holidayPolicy)) ||
    !isValidFreeText(item.note) ||
    typeof item.isActive !== "boolean" ||
    (item.id !== undefined && (typeof item.id !== "string" || !isValidFirestoreDocumentId(item.id))) ||
    (item.isOvernightEnd !== undefined && typeof item.isOvernightEnd !== "boolean")
  ) {
    throw new Error("invalid-pattern-input");
  }
  if (!isConsistentTimeRange(item.startTime, item.endTime, item.isOvernightEnd === true)) {
    throw new Error("invalid-time-range");
  }
  const holidayPolicy = resolvePatternHolidayPolicy({
    skipHolidays: item.skipHolidays,
    holidayPolicy: item.holidayPolicy,
  });
  return {
    ...(typeof item.id === "string" && { id: item.id }),
    clientId: item.clientId,
    dayOfWeek: [...new Set(item.dayOfWeek)].sort((a, b) => a - b),
    service: item.service,
    workerId: item.workerId,
    startTime: item.startTime,
    endTime: item.endTime,
    holidayPolicy,
    note: item.note,
    isActive: item.isActive,
    ...(item.isOvernightEnd && { isOvernightEnd: true }),
  };
}

function mapPatternDoc(doc: { id: string; data(): DocumentData | undefined }): Pattern {
  return { id: doc.id, ...doc.data() } as Pattern;
}

async function loadRefs(transaction: Transaction, clientIds: Set<string>, workerIds: Set<string>) {
  const db = getAdminDb();
  const clientSnaps = clientIds.size
    ? await transaction.getAll(...[...clientIds].map((id) => db.collection("clients").doc(id)))
    : [];
  const workerSnaps = workerIds.size
    ? await transaction.getAll(...[...workerIds].map((id) => db.collection("users").doc(id)))
    : [];
  return {
    clients: new Map(clientSnaps
      .filter((snap) => snap.exists)
      .map((snap) => [snap.id, { id: snap.id, ...snap.data() } as Client])),
    workers: new Map(workerSnaps
      .filter((snap) => snap.exists)
      .map((snap) => [snap.id, snap.data()])),
  };
}

/**
 * 패턴 저장의 대상자 판정 — 근무 저장(`checkScheduleWrite`)과 같은 순서: 사회복지사의 범위(저장할 대상자 → 수정 전 대상자, 설계 D3-05)를
 * 먼저 보고, 그다음 저장할 대상자가 활성인지(`isActive === true` 하나 — 아니면 누구나 400 `invalid-client`, 이 경로의 계약), 마지막으로
 * 수정 전 대상자를 지웠는지(`staffClientMutationError` — 사회복지사 404 `client-not-found`, 관리자는 옮긴다).
 */
function assertEditorCanSavePattern(
  editor: { uid: string; role: "admin" | "staff" },
  client: Client | undefined,
  previous: { client: Client | undefined } | undefined,
): asserts client is Client {
  if (editor.role === "staff" && !(client && isClientAssignedTo(client, editor.uid))) throw new Error("unassigned-client");
  if (!previous) {
    if (client?.isActive !== true) throw new Error("invalid-client");
    return;
  }
  const previousError = staffClientMutationError(editor, previous.client);
  if (previousError === "unassigned-client") throw new Error(previousError);
  if (client?.isActive !== true) throw new Error("invalid-client");
  if (previousError) throw new Error(previousError);
}

export async function POST(request: NextRequest) {
  meterRoute("POST /api/patterns");
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const body = await readJsonBody(request);
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > MAX_WRITE_BATCH_ITEMS) throw new Error("invalid-pattern-batch");
    const items: PatternInput[] = rawItems.map(validatePatternInput);
    const db = getAdminDb();
    const now = new Date().toISOString();

    await db.runTransaction(async (transaction) => {
      const updateRefs = items
        .filter((item): item is PatternInput & { id: string } => Boolean(item.id))
        .map((item) => db.collection("patterns").doc(item.id));
      const updateSnaps = updateRefs.length ? await transaction.getAll(...updateRefs) : [];
      if (updateSnaps.some((snap) => !snap.exists)) throw new Error("pattern-not-found");
      const existingById = new Map(updateSnaps.map((snap) => [snap.id, mapPatternDoc(snap)]));
      const clientIds = new Set<string>();
      const workerIds = new Set<string>();
      items.forEach((item) => {
        clientIds.add(item.clientId);
        workerIds.add(item.workerId);
      });
      existingById.forEach((pattern) => clientIds.add(pattern.clientId));
      const { clients, workers } = await loadRefs(transaction, clientIds, workerIds);

      for (const item of items) {
        const existing = item.id ? existingById.get(item.id) : undefined;
        const client = clients.get(item.clientId);
        const worker = workers.get(item.workerId);
        assertEditorCanSavePattern(editor, client, existing && { client: clients.get(existing.clientId) });
        if (!worker || !hasRole(worker, "worker") || !worker.isActive) throw new Error("invalid-worker");
        if (!client?.assignedStaffIds?.includes(item.workerId)) throw new Error("invalid-worker");

        const ref = item.id ? db.collection("patterns").doc(item.id) : db.collection("patterns").doc();
        const data = {
          clientId: item.clientId,
          clientName: client.name,
          dayOfWeek: item.dayOfWeek,
          service: item.service,
          workerId: item.workerId,
          workerName: worker.name,
          startTime: item.startTime,
          endTime: item.endTime,
          // 옛 사본 `skipHolidays`는 쓰지 않는다(설계 D1-03) — 문서를 통째로 쓰므로 옛 문서를 고치면 사본도 사라진다.
          holidayPolicy: item.holidayPolicy,
          ...(item.isOvernightEnd && { isOvernightEnd: true }),
          note: item.note,
          isActive: item.isActive,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        };
        transaction.set(ref, data);
        transaction.set(db.collection("auditLogs").doc(), buildPatternAuditLog({
          action: existing ? "pattern.update" : "pattern.create",
          actor: editor,
          pattern: { id: ref.id, ...data },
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
  meterRoute("DELETE /api/patterns");
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const body = await readJsonBody(request);
    const ids = parseIdBatch(body, "invalid-pattern-batch", isValidFirestoreDocumentId);
    const db = getAdminDb();
    const now = new Date().toISOString();

    await db.runTransaction(async (transaction) => {
      const refs = ids.map((id) => db.collection("patterns").doc(id));
      const snaps = await transaction.getAll(...refs);
      if (snaps.some((snap) => !snap.exists)) throw new Error("pattern-not-found");
      const patterns = snaps.map(mapPatternDoc);
      const clientIds = new Set(patterns.map((pattern) => pattern.clientId));
      const { clients } = await loadRefs(transaction, clientIds, new Set());

      patterns.forEach((pattern, index) => {
        // 지우기는 지운 대상자의 패턴도 된다(관리자 — 정리, A3-028). 사회복지사는 근무·할 일과 같은 판정.
        const blocked = staffClientMutationError(editor, clients.get(pattern.clientId));
        if (blocked) throw new Error(blocked);
        transaction.delete(refs[index]);
        transaction.set(db.collection("auditLogs").doc(), buildPatternAuditLog({
          action: "pattern.delete",
          actor: editor,
          pattern,
          timestamp: now,
        }));
      });
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
