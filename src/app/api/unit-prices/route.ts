import { NextRequest, NextResponse } from "next/server";
import { type DocumentData } from "firebase-admin/firestore";
import { LTC_GRADES, LTC_RATE_SERVICES } from "@/constants";
import { getAdminDb, requireAdmin } from "@/lib/firebase-admin";
import { buildUnitPriceAuditLog } from "@/utils/auditLog";
import { isValidFirestoreDocumentId } from "@/utils/scheduleMutation";
import type { UnitPrice } from "@/types";

export const runtime = "nodejs";

type UnitPriceInput = Omit<UnitPrice, "id" | "createdAt" | "updatedAt"> & {
  id?: string;
};

function validateUnitPriceInput(value: unknown): UnitPriceInput {
  const item = value as Partial<UnitPriceInput>;
  if (
    !item ||
    typeof item.year !== "number" ||
    !Number.isInteger(item.year) ||
    item.year < 2020 ||
    item.year > 2100 ||
    typeof item.service !== "string" ||
    !LTC_RATE_SERVICES.includes(item.service as (typeof LTC_RATE_SERVICES)[number]) ||
    typeof item.grade !== "string" ||
    !LTC_GRADES.includes(item.grade as (typeof LTC_GRADES)[number]) ||
    typeof item.minMinutes !== "number" ||
    !Number.isInteger(item.minMinutes) ||
    item.minMinutes < 0 ||
    typeof item.maxMinutes !== "number" ||
    !Number.isInteger(item.maxMinutes) ||
    item.maxMinutes <= item.minMinutes ||
    typeof item.basePrice !== "number" ||
    !Number.isFinite(item.basePrice) ||
    item.basePrice <= 0 ||
    (item.id !== undefined && (typeof item.id !== "string" || !isValidFirestoreDocumentId(item.id)))
  ) {
    throw new Error("invalid-unit-price-input");
  }
  return {
    ...(typeof item.id === "string" && { id: item.id }),
    year: item.year,
    service: item.service,
    grade: item.grade,
    minMinutes: item.minMinutes,
    maxMinutes: item.maxMinutes,
    basePrice: item.basePrice,
  };
}

function mapUnitPriceDoc(doc: { id: string; data(): DocumentData | undefined }): UnitPrice {
  return { id: doc.id, ...doc.data() } as UnitPrice;
}

function statusFor(message: string): number {
  if (message === "missing-token") return 401;
  if (message === "admin-required" || message === "active-user-required") return 403;
  if (message === "unit-price-not-found") return 404;
  if (message.startsWith("invalid-")) return 400;
  return 500;
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const body = await request.json();
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > 200) throw new Error("invalid-unit-price-batch");
    const items: UnitPriceInput[] = rawItems.map(validateUnitPriceInput);
    const db = getAdminDb();
    const now = new Date().toISOString();

    await db.runTransaction(async (transaction) => {
      const updateRefs = items
        .filter((item): item is UnitPriceInput & { id: string } => Boolean(item.id))
        .map((item) => db.collection("unitPrices").doc(item.id));
      const updateSnaps = updateRefs.length ? await transaction.getAll(...updateRefs) : [];
      if (updateSnaps.some((snap) => !snap.exists)) throw new Error("unit-price-not-found");
      const existingById = new Map(updateSnaps.map((snap) => [snap.id, mapUnitPriceDoc(snap)]));

      for (const item of items) {
        const existing = item.id ? existingById.get(item.id) : undefined;
        const ref = item.id ? db.collection("unitPrices").doc(item.id) : db.collection("unitPrices").doc();
        const data = {
          year: item.year,
          service: item.service,
          grade: item.grade,
          minMinutes: item.minMinutes,
          maxMinutes: item.maxMinutes,
          basePrice: item.basePrice,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        };
        const unitPrice = { id: ref.id, ...data };
        transaction.set(ref, data);
        transaction.set(db.collection("auditLogs").doc(), buildUnitPriceAuditLog({
          action: existing ? "unitPrice.update" : "unitPrice.create",
          actor: { ...actor, role: "admin" },
          unitPrice,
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
    const actor = await requireAdmin(request.headers.get("authorization"));
    const body = await request.json();
    const rawIds: unknown[] = Array.isArray(body.ids) ? body.ids : [];
    const ids = rawIds.filter((id): id is string => typeof id === "string");
    if (ids.length !== rawIds.length || ids.length === 0 || ids.length > 200 || ids.some((id) => !isValidFirestoreDocumentId(id))) {
      throw new Error("invalid-unit-price-batch");
    }
    const db = getAdminDb();
    const now = new Date().toISOString();

    await db.runTransaction(async (transaction) => {
      const refs = ids.map((id) => db.collection("unitPrices").doc(id));
      const snaps = await transaction.getAll(...refs);
      if (snaps.some((snap) => !snap.exists)) throw new Error("unit-price-not-found");
      snaps.forEach((snap, index) => {
        const unitPrice = mapUnitPriceDoc(snap);
        transaction.delete(refs[index]);
        transaction.set(db.collection("auditLogs").doc(), buildUnitPriceAuditLog({
          action: "unitPrice.delete",
          actor: { ...actor, role: "admin" },
          unitPrice,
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
