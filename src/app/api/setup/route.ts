import { NextRequest, NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebase-admin";

export const runtime = "nodejs";

async function hasAnyUser(): Promise<boolean> {
  const snap = await adminDb.collection("users").limit(1).get();
  return !snap.empty;
}

export async function GET() {
  try {
    return NextResponse.json({ hasUsers: await hasAnyUser() });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    if (await hasAnyUser()) {
      return NextResponse.json({ error: "Setup already completed" }, { status: 409 });
    }

    const { loginId, password, name } = await request.json();
    if (!loginId || !password || !name) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    const email = `${loginId}@center.local`;
    const credential = await adminAuth.createUser({ email, password, displayName: name, disabled: false });
    await adminDb.collection("users").doc(credential.uid).set({
      uid: credential.uid,
      loginId,
      name,
      role: "admin",
      email,
      isActive: true,
      createdAt: new Date().toISOString(),
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
