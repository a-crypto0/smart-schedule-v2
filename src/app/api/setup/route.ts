import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import { buildUserAdminAuditLog } from "@/domain/audit/auditLog";

export const runtime = "nodejs";
const BOOTSTRAP_LOCK_TTL_MS = 10 * 60 * 1000;

function hasValidBootstrapSecret(request: NextRequest): boolean {
  const expected = process.env.SETUP_BOOTSTRAP_SECRET;
  const supplied = request.headers.get("x-setup-secret") ?? "";
  if (!expected || !supplied) return false;
  const expectedBuffer = Buffer.from(expected);
  const suppliedBuffer = Buffer.from(supplied);
  return expectedBuffer.length === suppliedBuffer.length && timingSafeEqual(expectedBuffer, suppliedBuffer);
}

async function hasAnyUser(): Promise<boolean> {
  const adminDb = getAdminDb();
  const snap = await adminDb.collection("users").limit(1).get();
  return !snap.empty;
}

export async function GET(request: NextRequest) {
  try {
    if (!process.env.SETUP_BOOTSTRAP_SECRET) {
      return NextResponse.json({ error: "Setup is unavailable" }, { status: 404 });
    }
    if (!hasValidBootstrapSecret(request)) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return NextResponse.json({ hasUsers: await hasAnyUser() });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    if (!process.env.SETUP_BOOTSTRAP_SECRET) {
      return NextResponse.json({ error: "Server bootstrap secret is not configured" }, { status: 503 });
    }
    if (!hasValidBootstrapSecret(request)) {
      return NextResponse.json({ error: "Invalid bootstrap secret" }, { status: 403 });
    }

    const { loginId, password, name } = await request.json();
    if (!loginId || !password || !name) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    if (await hasAnyUser()) {
      return NextResponse.json({ error: "Setup already completed" }, { status: 409 });
    }

    const adminAuth = getAdminAuth();
    const adminDb = getAdminDb();
    const bootstrapRef = adminDb.collection("settings").doc("bootstrap");
    try {
      await adminDb.runTransaction(async (transaction) => {
        const bootstrap = await transaction.get(bootstrapRef);
        if (bootstrap.exists) {
          const state = bootstrap.data();
          const createdAt = typeof state?.createdAt === "string" ? Date.parse(state.createdAt) : NaN;
          const isStaleCreating =
            state?.status === "creating" &&
            Number.isFinite(createdAt) &&
            Date.now() - createdAt > BOOTSTRAP_LOCK_TTL_MS;
          if (!isStaleCreating) {
            throw new Error(state?.status === "creating" ? "setup-in-progress" : "setup-completed");
          }
        }
        transaction.set(bootstrapRef, {
          status: "creating",
          createdAt: new Date().toISOString(),
        });
      });
    } catch (error) {
      if (error instanceof Error && (error.message === "setup-completed" || error.message === "setup-in-progress")) {
        const message = error.message === "setup-in-progress" ? "Setup is already in progress" : "Setup already completed";
        return NextResponse.json({ error: message }, { status: 409 });
      }
      throw error;
    }

    const email = `${loginId}@center.local`;
    let createdUid: string | null = null;
    try {
      const credential = await adminAuth.createUser({ email, password, displayName: name, disabled: false });
      createdUid = credential.uid;
      const now = new Date().toISOString();
      const userData = {
        uid: credential.uid,
        loginId,
        name,
        role: "admin",
        roles: ["admin"],
        email,
        isActive: true,
        createdAt: now,
      };
      // 최초·최고권한 계정 생성도 감사 추적에 남긴다 (사용자 문서와 같은 batch로 원자 기록).
      const batch = adminDb.batch();
      batch.set(adminDb.collection("users").doc(credential.uid), userData);
      batch.set(adminDb.collection("auditLogs").doc(), buildUserAdminAuditLog({
        action: "admin.account.create",
        actor: { uid: credential.uid, name, role: "admin" },
        target: userData,
        timestamp: now,
      }));
      await batch.commit();
      await bootstrapRef.set({ status: "completed", adminUid: credential.uid }, { merge: true });
    } catch (error) {
      if (createdUid) {
        await Promise.allSettled([
          adminAuth.deleteUser(createdUid),
          adminDb.collection("users").doc(createdUid).delete(),
        ]);
      }
      await bootstrapRef.delete();
      throw error;
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
