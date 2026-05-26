import { NextRequest, NextResponse } from "next/server";
import { randomInt } from "node:crypto";
import { getAdminAuth, requireAdmin } from "@/lib/firebase-admin";

export const runtime = "nodejs";

function generateTempPassword(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*";
  let password = "";
  for (let i = 0; i < 16; i++) password += chars.charAt(randomInt(chars.length));
  return password;
}

export async function POST(request: NextRequest) {
  try {
    await requireAdmin(request.headers.get("authorization"));
    const { uid } = await request.json();
    if (!uid || typeof uid !== "string") {
      return NextResponse.json({ error: "Invalid uid parameter" }, { status: 400 });
    }

    const newPassword = generateTempPassword();
    const adminAuth = getAdminAuth();
    await adminAuth.updateUser(uid, { password: newPassword });

    return NextResponse.json({ success: true, newPassword });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    const status = message === "missing-token" ? 401 : message === "admin-required" || message === "active-user-required" ? 403 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
