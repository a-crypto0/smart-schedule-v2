import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, requireAdmin } from "@/lib/firebase-admin";
import { consumeScopedRateLimit } from "@/lib/mutationRateLimit";
import { buildDataResetAuditLog } from "@/utils/auditLog";
import { DATA_RESET_CONFIRM_TEXT, RESET_COLLECTIONS, chunkDocumentIds } from "@/utils/dataReset";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    // 되돌릴 수 없는 전체 삭제이므로 UI 확인 문구를 서버에서도 재검증한다.
    const body = await request.json().catch(() => null);
    const confirmText = body && typeof body === "object" ? (body as Record<string, unknown>).confirmText : undefined;
    if (confirmText !== DATA_RESET_CONFIRM_TEXT) throw new Error("invalid-confirmation");
    const adminDb = getAdminDb();
    const now = new Date().toISOString();
    await consumeScopedRateLimit(adminDb, "data-reset", actor.uid, now, { maxAttempts: 3 });
    const deletedCounts: Record<string, number> = {};

    for (const col of RESET_COLLECTIONS) {
      const docs = await adminDb.collection(col).listDocuments();
      deletedCounts[col] = docs.length;
      for (const ids of chunkDocumentIds(docs.map((doc) => doc.id))) {
        const batch = adminDb.batch();
        ids.forEach((id) => batch.delete(adminDb.collection(col).doc(id)));
        await batch.commit();
      }
    }

    await adminDb.collection("auditLogs").doc().set(buildDataResetAuditLog({
      actor: { ...actor, role: "admin" },
      deletedCounts,
      timestamp: now,
    }));

    return NextResponse.json({ success: true, deletedCounts });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    const status = message === "missing-token" ? 401
      : message === "admin-required" || message === "active-user-required" ? 403
      : message === "invalid-confirmation" ? 400
      : message === "rate-limit-exceeded" ? 429
      : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
