import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb, requireAdmin } from "@/lib/firebase-admin";

export const runtime = "nodejs";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ uid: string }> },
) {
  try {
    await requireAdmin(request.headers.get("authorization"));
    const { uid } = await params;
    const { isActive } = await request.json();
    if (typeof isActive !== "boolean") {
      return NextResponse.json({ error: "Invalid isActive" }, { status: 400 });
    }

    const adminAuth = getAdminAuth();
    const adminDb = getAdminDb();
    await Promise.all([
      adminDb.collection("users").doc(uid).update({ isActive }),
      adminAuth.updateUser(uid, { disabled: !isActive }),
    ]);

    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    const status = message === "missing-token" ? 401 : message === "admin-required" || message === "active-user-required" ? 403 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
