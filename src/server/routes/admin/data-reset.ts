// src/server/routes/admin/data-reset.ts
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { randomUUID } from "node:crypto";
import { FieldValue } from "@/server/firebase/firestore";
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { getAdminDb, invalidateMaintenanceFlagCache, requireAdmin } from "@/server/firebase/admin";
import { consumeScopedRateLimit } from "@/server/security/rateLimit";
import {
  buildDataResetAuditLog,
  buildDataResetFailureAuditLog,
} from "@/domain/audit/auditLog";
import {
  DATA_RESET_CONFIRM_TEXT,
  DATA_RESET_OPERATION_COLLECTION,
  DATA_RESET_OPERATION_ID,
  RESET_COLLECTIONS,
  chunkDocumentIds,
  isDataResetLockActive,
  type DataResetOperation,
} from "@/domain/admin/dataReset";
import { apiError } from "@/server/http/apiErrorResponse";
import { meterRoute } from "@/server/firebase/readMeter";

export async function GET(request: NextRequest) {
  meterRoute("GET /api/admin/data-reset");
  try {
    await requireAdmin(request.headers.get("authorization"), { allowMaintenance: true, checkRevoked: true });
    const state = await getAdminDb()
      .collection(DATA_RESET_OPERATION_COLLECTION)
      .doc(DATA_RESET_OPERATION_ID)
      .get();
    return NextResponse.json({ state: state.data() ?? null });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  meterRoute("POST /api/admin/data-reset");
  let operationId = "";
  let currentCollection: string | undefined;
  let actor: { uid: string; name: string } | undefined;
  try {
    actor = await requireAdmin(request.headers.get("authorization"), { allowMaintenance: true, checkRevoked: true });
    const { confirmText } = await readJsonBody(request);
    if (confirmText !== DATA_RESET_CONFIRM_TEXT) throw new Error("invalid-confirmation");

    const adminDb = getAdminDb();
    const startedAt = new Date().toISOString();
    await consumeScopedRateLimit(adminDb, "data-reset", actor.uid, startedAt, { maxAttempts: 3 });
    const operationRef = adminDb.collection(DATA_RESET_OPERATION_COLLECTION).doc(DATA_RESET_OPERATION_ID);
    let startIndex = 0;
    let deletedCounts: Record<string, number> = {};
    let resumed = false;

    await adminDb.runTransaction(async (transaction) => {
      const stateSnap = await transaction.get(operationRef);
      const state = stateSnap.data();
      if (isDataResetLockActive(state, Date.parse(startedAt))) throw new Error("data-reset-in-progress");

      resumed = Boolean(
        state
        && (state.status === "failed" || state.status === "running")
        && typeof state.operationId === "string",
      );
      operationId = resumed ? state!.operationId : randomUUID();
      startIndex = resumed && Number.isInteger(state!.currentCollectionIndex)
        ? Math.max(0, state!.currentCollectionIndex)
        : 0;
      deletedCounts = resumed && state!.deletedCounts && typeof state!.deletedCounts === "object"
        ? { ...state!.deletedCounts as Record<string, number> }
        : {};

      transaction.set(operationRef, {
        operationId,
        status: "running",
        ownerUid: actor!.uid,
        currentCollectionIndex: startIndex,
        deletedCounts,
        startedAt: resumed && typeof state!.startedAt === "string" ? state!.startedAt : startedAt,
        ...(resumed && { resumedAt: startedAt }),
        updatedAt: startedAt,
      } satisfies DataResetOperation);
    });
    // 점검 플래그는 짧은 TTL로 캐시된다 — 상태를 바꿀 때마다 이 인스턴스의 캐시를 비운다.
    invalidateMaintenanceFlagCache();

    for (let index = startIndex; index < RESET_COLLECTIONS.length; index += 1) {
      const collection = RESET_COLLECTIONS[index];
      currentCollection = collection;
      await operationRef.update({ currentCollection: collection, currentCollectionIndex: index, updatedAt: new Date().toISOString() });
      const docs = await adminDb.collection(collection).listDocuments();

      for (const ids of chunkDocumentIds(docs.map((doc) => doc.id))) {
        const batch = adminDb.batch();
        ids.forEach((id) => batch.delete(adminDb.collection(collection).doc(id)));
        batch.update(operationRef, {
          [`deletedCounts.${collection}`]: FieldValue.increment(ids.length),
          updatedAt: new Date().toISOString(),
        });
        await batch.commit();
        deletedCounts[collection] = (deletedCounts[collection] ?? 0) + ids.length;
      }

      if (!(collection in deletedCounts)) deletedCounts[collection] = 0;
      await operationRef.update({
        [`deletedCounts.${collection}`]: deletedCounts[collection],
        currentCollectionIndex: index + 1,
        updatedAt: new Date().toISOString(),
      });
    }

    const completedAt = new Date().toISOString();
    const finalBatch = adminDb.batch();
    finalBatch.update(operationRef, {
      status: "completed",
      currentCollection: FieldValue.delete(),
      currentCollectionIndex: RESET_COLLECTIONS.length,
      completedAt,
      updatedAt: completedAt,
      lastError: FieldValue.delete(),
    });
    finalBatch.set(adminDb.collection("auditLogs").doc(), buildDataResetAuditLog({
      actor: { ...actor, role: "admin" },
      deletedCounts,
      timestamp: completedAt,
    }));
    await finalBatch.commit();
    invalidateMaintenanceFlagCache();

    return NextResponse.json({ success: true, operationId, resumed, deletedCounts });
  } catch (error) {
    if (operationId && actor) {
      const failedAt = new Date().toISOString();
      try {
        const adminDb = getAdminDb();
        const failureBatch = adminDb.batch();
        failureBatch.set(
          adminDb.collection(DATA_RESET_OPERATION_COLLECTION).doc(DATA_RESET_OPERATION_ID),
          {
            status: "failed",
            currentCollection: currentCollection ?? null,
            lastError: "data-reset-failed",
            failedAt,
            updatedAt: failedAt,
          },
          { merge: true },
        );
        failureBatch.set(adminDb.collection("auditLogs").doc(), buildDataResetFailureAuditLog({
          actor: { ...actor, role: "admin" },
          operationId,
          currentCollection,
          error: "data-reset-failed",
          timestamp: failedAt,
        }));
        await failureBatch.commit();
        invalidateMaintenanceFlagCache();
      } catch (failureStateError) {
        console.error("Failed to persist data reset failure state", failureStateError);
      }
      return apiError("data-reset-failed", undefined, { operationId });
    }
    return apiErrorResponse(error);
  }
}
