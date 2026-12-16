// src/server/routes/unit-prices.ts
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { type DocumentData } from "@/server/firebase/firestore";
import { LTC_VISIT_SERVICES, type LtcVisitService } from "@/domain/service/serviceRegistry";
import { getAdminDb, requireAdmin } from "@/server/firebase/admin";
import { buildUnitPriceAuditLog } from "@/domain/audit/auditLog";
import { isValidFirestoreDocumentId } from "@/domain/shared/documentId";
import { isValidPeriodYear } from "@/domain/shared/inputLimits";
import type { UnitPrice } from "@/types";
import { parseIdBatch } from "@/server/http/requestParams";
import { MAX_WRITE_BATCH_ITEMS } from "@/domain/shared/batchLimits";
import { LTC_RATE_GRADES } from "@/domain/service/voucherPricing";
import { LTC_MONTHLY_LIMIT_GRADES, LTC_MONTHLY_LIMIT_SERVICE } from "@/domain/service/ltcMonthlyLimit";
import { meterRoute } from "@/server/firebase/readMeter";

type UnitPriceInput = Omit<UnitPrice, "id" | "createdAt" | "updatedAt"> & {
  id?: string;
};

/** 방문 단가 행 — 방문 서비스·단가 등급(공통 포함)·분 구간(이상 < 미만). */
function isValidVisitRateShape(item: Partial<UnitPriceInput>): boolean {
  return (
    LTC_VISIT_SERVICES.includes(item.service as LtcVisitService) &&
    (LTC_RATE_GRADES as readonly string[]).includes(item.grade as string) &&
    typeof item.minMinutes === "number" &&
    Number.isInteger(item.minMinutes) &&
    item.minMinutes >= 0 &&
    typeof item.maxMinutes === "number" &&
    Number.isInteger(item.maxMinutes) &&
    item.maxMinutes > item.minMinutes
  );
}

/** 등급별 재가급여 월 한도액 행 — 대상자 등급('공통' 없음)·구간 0·0·원 단위 정수(`domain/service/ltcMonthlyLimit.ts`). */
function isValidMonthlyLimitShape(item: Partial<UnitPriceInput>): boolean {
  return (
    item.service === LTC_MONTHLY_LIMIT_SERVICE &&
    (LTC_MONTHLY_LIMIT_GRADES as readonly string[]).includes(item.grade as string) &&
    item.minMinutes === 0 &&
    item.maxMinutes === 0 &&
    Number.isInteger(item.basePrice)
  );
}

function validateUnitPriceInput(value: unknown): UnitPriceInput {
  const item = value as Partial<UnitPriceInput>;
  if (
    !item ||
    !isValidPeriodYear(item.year) ||
    typeof item.service !== "string" ||
    typeof item.grade !== "string" ||
    !(isValidVisitRateShape(item) || isValidMonthlyLimitShape(item)) ||
    typeof item.minMinutes !== "number" ||
    typeof item.maxMinutes !== "number" ||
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

export async function POST(request: NextRequest) {
  meterRoute("POST /api/unit-prices");
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const body = await readJsonBody(request);
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > MAX_WRITE_BATCH_ITEMS) throw new Error("invalid-unit-price-batch");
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
    return apiErrorResponse(error);
  }
}

export async function DELETE(request: NextRequest) {
  meterRoute("DELETE /api/unit-prices");
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const body = await readJsonBody(request);
    const ids = parseIdBatch(body, "invalid-unit-price-batch", isValidFirestoreDocumentId);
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
    return apiErrorResponse(error);
  }
}
