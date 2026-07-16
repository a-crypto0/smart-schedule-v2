import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { type DocumentData, type Transaction } from "@/server/firebase/firestore";
import { SERVICES } from "@/constants";
import { getAdminDb, requireScheduleEditor } from "@/server/firebase/admin";
import { buildPatternAuditLog } from "@/domain/audit/auditLog";
import { hasRole } from "@/domain/access/roles";
import {
  isConsistentTimeRange,
  isValidFirestoreDocumentId,
  isValidTimeString,
} from "@/domain/schedule/scheduleMutation";
import type { Client, Pattern } from "@/types";
import { isValidFreeText } from "@/domain/shared/inputLimits";
import { isPatternHolidayPolicy, resolvePatternHolidayPolicy } from "@/domain/voucher/patternHolidayPolicy";

export const runtime = "nodejs";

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
    !SERVICES.includes(item.service as (typeof SERVICES)[number]) ||
    typeof item.workerId !== "string" ||
    !isValidFirestoreDocumentId(item.workerId) ||
    typeof item.startTime !== "string" ||
    !isValidTimeString(item.startTime) ||
    typeof item.endTime !== "string" ||
    !isValidTimeString(item.endTime) ||
    typeof item.skipHolidays !== "boolean" ||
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
    skipHolidays: holidayPolicy === "exclude",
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

function assertEditorClient(editor: { uid: string; role: "admin" | "staff" }, client: Client | undefined) {
  if (!client || client.isActive === false) throw new Error("invalid-client");
  if (editor.role === "staff" && !client.assignedStaffIds?.includes(editor.uid)) {
    throw new Error("unassigned-client");
  }
}

export async function POST(request: NextRequest) {
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const body = await readJsonBody(request);
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > 200) throw new Error("invalid-pattern-batch");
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
        assertEditorClient(editor, client);
        if (existing) assertEditorClient(editor, clients.get(existing.clientId));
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
          skipHolidays: item.skipHolidays,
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
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const body = await readJsonBody(request);
    const rawIds: unknown[] = Array.isArray(body.ids) ? body.ids : [];
    const ids = rawIds.filter((id): id is string => typeof id === "string");
    if (ids.length !== rawIds.length || ids.length === 0 || ids.length > 200 || ids.some((id) => !isValidFirestoreDocumentId(id))) {
      throw new Error("invalid-pattern-batch");
    }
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
        assertEditorClient(editor, clients.get(pattern.clientId));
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
