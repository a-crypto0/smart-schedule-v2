import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, requireAdmin } from "@/lib/firebase-admin";
import { buildDataResetAuditLog } from "@/utils/auditLog";
import { RESET_COLLECTIONS, chunkDocumentIds } from "@/utils/dataReset";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const adminDb = getAdminDb();
    const now = new Date().toISOString();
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
    const status = message === "missing-token" ? 401 : message === "admin-required" || message === "active-user-required" ? 403 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
