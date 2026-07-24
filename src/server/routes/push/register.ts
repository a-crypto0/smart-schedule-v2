// src/server/routes/push/register.ts
// 기기 푸시 토큰 등록 + 알림 설정 저장. 클라이언트 write는 rules에서 차단되므로 이 경계만 사용.
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { getAdminDb, requireActiveUser } from "@/server/firebase/admin";
import { consumeScopedRateLimit } from "@/server/security/rateLimit";
import { pushTokenDocId } from "@/server/notifications/push";
import { resolveNotificationPrefs, type NotificationPrefs } from "@/types";
import { COLLECTIONS } from "@/constants";

export const runtime = "nodejs";

const MAX_TOKEN_LENGTH = 4096;

function parsePrefs(value: unknown): Partial<NotificationPrefs> | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const prefs: Partial<NotificationPrefs> = {};
  if (typeof raw.shiftReminder === "boolean") prefs.shiftReminder = raw.shiftReminder;
  if (typeof raw.todoReminder === "boolean") prefs.todoReminder = raw.todoReminder;
  if (typeof raw.announcements === "boolean") prefs.announcements = raw.announcements;
  if (typeof raw.leadMinutes === "number") prefs.leadMinutes = raw.leadMinutes;
  return prefs;
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireActiveUser(request.headers.get("authorization"));
    const body = (await readJsonBody(request)) as { token?: unknown; prefs?: unknown };

    const db = getAdminDb();
    const now = new Date().toISOString();
    await consumeScopedRateLimit(db, "push-register", actor.uid, now, { maxAttempts: 30, windowMs: 60_000 });

    const token = typeof body.token === "string" ? body.token.trim() : "";
    const partialPrefs = parsePrefs(body.prefs);
    if (!token && !partialPrefs) throw new Error("invalid-push-register");
    if (token && token.length > MAX_TOKEN_LENGTH) throw new Error("invalid-push-register");

    const batch = db.batch();

    if (token) {
      const userAgent = (request.headers.get("user-agent") ?? "").slice(0, 512);
      batch.set(
        db.collection(COLLECTIONS.PUSH_TOKENS).doc(pushTokenDocId(token)),
        { token, uid: actor.uid, platform: "web", userAgent, createdAt: now, lastSeenAt: now },
        { merge: true },
      );
    }

    if (partialPrefs) {
      // 기존 값 위에 병합하고 기본값으로 정규화(누락 필드 방지).
      const snap = await db.collection(COLLECTIONS.USERS).doc(actor.uid).get();
      const existing = snap.data()?.notificationPrefs as Partial<NotificationPrefs> | undefined;
      const merged = resolveNotificationPrefs({ ...existing, ...partialPrefs });
      batch.set(db.collection(COLLECTIONS.USERS).doc(actor.uid), { notificationPrefs: merged }, { merge: true });
    }

    await batch.commit();
    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

/** 로그아웃/기기 해제 시 토큰 삭제. */
export async function DELETE(request: NextRequest) {
  try {
    const actor = await requireActiveUser(request.headers.get("authorization"));
    const body = (await readJsonBody(request)) as { token?: unknown };
    const token = typeof body.token === "string" ? body.token.trim() : "";
    if (!token) throw new Error("invalid-push-register");

    const db = getAdminDb();
    const ref = db.collection(COLLECTIONS.PUSH_TOKENS).doc(pushTokenDocId(token));
    const snap = await ref.get();
    // 본인 토큰만 삭제(다른 사용자 토큰 문서 무단 삭제 방지).
    if (snap.exists && snap.data()?.uid === actor.uid) await ref.delete();

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
