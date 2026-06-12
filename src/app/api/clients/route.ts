import { NextRequest, NextResponse } from "next/server";
import { FieldValue, type DocumentData } from "firebase-admin/firestore";
import { getAdminDb, requireScheduleEditor } from "@/lib/firebase-admin";
import { buildClientAuditLog } from "@/utils/auditLog";
import {
  applyClientMutationForAudit,
  assertClientBatchSize,
  assertClientMutationAllowed,
  assertStaffCanMutateClient,
  normalizeClientMutationInput,
  type ClientMutationInput,
} from "@/utils/clientMutation";
import { isValidFirestoreDocumentId } from "@/utils/scheduleMutation";
import type { Client } from "@/types";

export const runtime = "nodejs";

function mapClientDoc(doc: { id: string; data(): DocumentData | undefined }): Client {
  return { id: doc.id, ...doc.data() } as Client;
}

function statusFor(message: string): number {
  if (message === "missing-token") return 401;
  if (
    message === "admin-required" ||
    message === "editor-required" ||
    message === "active-user-required" ||
    message === "unassigned-client"
  ) return 403;
  if (message === "client-not-found") return 404;
  if (message === "client-has-records") return 409;
  if (message.startsWith("invalid-")) return 400;
  return 500;
}

function buildCreatePayload(data: Partial<Client>, now: string): Omit<Client, "id"> {
  if (!data.name) throw new Error("invalid-client-input");
  return {
    name: data.name,
    assignedStaffIds: data.assignedStaffIds ?? [],
    isActive: data.isActive ?? true,
    createdAt: now,
    ...(data.serviceLimits !== undefined && { serviceLimits: data.serviceLimits }),
    ...(data.활동지원Voucher !== undefined && { 활동지원Voucher: data.활동지원Voucher }),
    ...(data.활동지원CarryoverStartMonth !== undefined && { 활동지원CarryoverStartMonth: data.활동지원CarryoverStartMonth }),
    ...(data.활동지원InitialCarryover !== undefined && { 활동지원InitialCarryover: data.활동지원InitialCarryover }),
    ...(data.주간활동ExtendedHours !== undefined && { 주간활동ExtendedHours: data.주간활동ExtendedHours }),
    ...(data.장기요양Grade !== undefined && { 장기요양Grade: data.장기요양Grade }),
    ...(data.장기요양MonthlyAmount !== undefined && { 장기요양MonthlyAmount: data.장기요양MonthlyAmount }),
    ...(data.돌봄코치AnnualLimit !== undefined && { 돌봄코치AnnualLimit: data.돌봄코치AnnualLimit }),
    ...(data.시니어SessionLimit !== undefined && { 시니어SessionLimit: data.시니어SessionLimit }),
  };
}

function withDeleteSentinels(data: Partial<Client>, deleteFields: string[]): Record<string, unknown> {
  const payload: Record<string, unknown> = { ...data };
  deleteFields.forEach((field) => {
    payload[field] = FieldValue.delete();
  });
  return payload;
}

export async function POST(request: NextRequest) {
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const body = await request.json();
    const rawItems = Array.isArray(body.items) ? body.items : [];
    assertClientBatchSize(rawItems.length);
    const items: ClientMutationInput[] = rawItems.map(normalizeClientMutationInput);
    items.forEach((item) => assertClientMutationAllowed(item, editor.role));

    const updateIds = items.flatMap((item) => item.id ? [item.id] : []);
    if (new Set(updateIds).size !== updateIds.length) throw new Error("invalid-client-batch");

    const db = getAdminDb();
    const now = new Date().toISOString();

    await db.runTransaction(async (transaction) => {
      const updateRefs = items
        .filter((item): item is ClientMutationInput & { id: string } => Boolean(item.id))
        .map((item) => db.collection("clients").doc(item.id));
      const updateSnaps = updateRefs.length ? await transaction.getAll(...updateRefs) : [];
      if (updateSnaps.some((snap) => !snap.exists)) throw new Error("client-not-found");
      const existingById = new Map(updateSnaps.map((snap) => [snap.id, mapClientDoc(snap)]));

      for (const item of items) {
        if (!item.id) {
          if (editor.role !== "admin") throw new Error("admin-required");
          const ref = db.collection("clients").doc();
          const payload = buildCreatePayload(item.data, now);
          const client = { id: ref.id, ...payload };
          transaction.set(ref, payload);
          transaction.set(db.collection("auditLogs").doc(), buildClientAuditLog({
            action: "client.create",
            actor: editor,
            client,
            timestamp: now,
          }));
          continue;
        }

        const ref = db.collection("clients").doc(item.id);
        const existing = existingById.get(item.id);
        assertStaffCanMutateClient(editor, existing);
        const payload = {
          ...withDeleteSentinels(item.data, item.deleteFields),
          updatedAt: now,
        };
        transaction.update(ref, payload);
        const client = applyClientMutationForAudit(existing, ref.id, item.data, item.deleteFields);
        transaction.set(db.collection("auditLogs").doc(), buildClientAuditLog({
          action: "client.update",
          actor: editor,
          client,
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
    if (editor.role !== "admin") throw new Error("admin-required");
    const body = await request.json();
    const hard = body?.mode === "hard";
    const rawIds: unknown[] = Array.isArray(body.ids) ? body.ids : [];
    const ids = rawIds.filter((id): id is string => typeof id === "string");
    if (
      ids.length !== rawIds.length ||
      ids.length === 0 ||
      ids.length > 200 ||
      ids.some((id) => !isValidFirestoreDocumentId(id)) ||
      new Set(ids).size !== ids.length
    ) {
      throw new Error("invalid-client-batch");
    }

    const db = getAdminDb();
    const now = new Date().toISOString();

    await db.runTransaction(async (transaction) => {
      const refs = ids.map((id) => db.collection("clients").doc(id));
      const snaps = await transaction.getAll(...refs);
      if (snaps.some((snap) => !snap.exists)) throw new Error("client-not-found");

      if (hard) {
        // 완전 삭제는 이력(근무/할일/패턴)이 전혀 없을 때만 허용한다.
        // 모든 읽기를 쓰기보다 먼저 수행해야 하므로 참조 검사를 선행한다.
        for (const id of ids) {
          const [schedules, todos, patterns] = await Promise.all([
            transaction.get(db.collection("schedules").where("clientId", "==", id).limit(1)),
            transaction.get(db.collection("todos").where("clientId", "==", id).limit(1)),
            transaction.get(db.collection("patterns").where("clientId", "==", id).limit(1)),
          ]);
          if (!schedules.empty || !todos.empty || !patterns.empty) {
            throw new Error("client-has-records");
          }
        }
        snaps.forEach((snap, index) => {
          transaction.delete(refs[index]);
          transaction.set(db.collection("auditLogs").doc(), buildClientAuditLog({
            action: "client.delete",
            actor: editor,
            client: mapClientDoc(snap),
            timestamp: now,
          }));
        });
        return;
      }

      // 기본: soft-delete(비활성화) — 이력 보존
      snaps.forEach((snap, index) => {
        const client = { ...mapClientDoc(snap), isActive: false };
        transaction.update(refs[index], { isActive: false, updatedAt: now });
        transaction.set(db.collection("auditLogs").doc(), buildClientAuditLog({
          action: "client.delete",
          actor: editor,
          client,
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
