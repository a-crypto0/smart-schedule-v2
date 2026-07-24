// src/server/routes/announcements.ts
// 전체공지 발송 + 공지 확인 시각 갱신. 클라이언트 write는 rules에서 차단 — 이 경계만 사용.
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { getAdminDb, requireScheduleEditor } from "@/server/firebase/admin";
import { consumeScopedRateLimit } from "@/server/security/rateLimit";
import { sendPushToUsers } from "@/server/notifications/push";
import { buildAnnouncementAuditLog } from "@/domain/audit/auditLog";
import {
  resolveNotificationPrefs,
  ANNOUNCEMENT_TITLE_MAX,
  ANNOUNCEMENT_BODY_MAX,
  type Announcement,
  type AnnouncementInput,
  type NotificationPrefs,
} from "@/types";
import { COLLECTIONS } from "@/constants";

export const runtime = "nodejs";

function validateInput(value: unknown): AnnouncementInput {
  const raw = (value ?? {}) as Record<string, unknown>;
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  const body = typeof raw.body === "string" ? raw.body.trim() : "";
  const targetType = raw.targetType;
  if (!title || title.length > ANNOUNCEMENT_TITLE_MAX) throw new Error("invalid-announcement");
  if (!body || body.length > ANNOUNCEMENT_BODY_MAX) throw new Error("invalid-announcement");
  if (targetType !== "client" && targetType !== "center") throw new Error("invalid-announcement");
  if (targetType === "client") {
    const clientId = typeof raw.clientId === "string" ? raw.clientId.trim() : "";
    if (!clientId) throw new Error("invalid-announcement");
    return { title, body, targetType, clientId };
  }
  return { title, body, targetType };
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireScheduleEditor(request.headers.get("authorization"));
    const input = validateInput(await readJsonBody(request));

    const db = getAdminDb();
    const now = new Date().toISOString();
    await consumeScopedRateLimit(db, "announcement", actor.uid, now, { maxAttempts: 20, windowMs: 60_000 });

    let recipientUids: string[] = [];
    let clientName: string | undefined;

    if (input.targetType === "client") {
      const clientSnap = await db.collection(COLLECTIONS.CLIENTS).doc(input.clientId!).get();
      if (!clientSnap.exists) throw new Error("client-not-found");
      const client = clientSnap.data()!;
      const assigned: string[] = Array.isArray(client.assignedStaffIds)
        ? client.assignedStaffIds.filter((x: unknown): x is string => typeof x === "string")
        : [];
      // staff(비관리자)는 담당 대상자에게만 공지할 수 있다(할일 뮤테이션 게이트와 동일).
      if (actor.role !== "admin" && !assigned.includes(actor.uid)) throw new Error("unassigned-client");
      clientName = typeof client.name === "string" ? client.name : undefined;
      recipientUids = assigned;
    } else {
      // 센터 전체 공지는 admin 전용. 활성 사용자 전원(발송자 제외).
      if (actor.role !== "admin") throw new Error("admin-required");
      const usersSnap = await db.collection(COLLECTIONS.USERS).where("isActive", "==", true).get();
      recipientUids = usersSnap.docs.map((doc) => doc.id).filter((uid) => uid !== actor.uid);
    }

    const ref = db.collection(COLLECTIONS.ANNOUNCEMENTS).doc();
    const announcement: Announcement = {
      id: ref.id,
      title: input.title,
      body: input.body,
      targetType: input.targetType,
      ...(input.targetType === "client" && { clientId: input.clientId, clientName }),
      recipientUids,
      createdBy: actor.uid,
      createdByName: actor.name,
      createdAt: now,
    };

    const batch = db.batch();
    batch.set(ref, announcement);
    batch.set(
      db.collection("auditLogs").doc(),
      buildAnnouncementAuditLog({ actor, announcement, timestamp: now }),
    );
    await batch.commit();

    // 푸시 발송 — 공지 수신을 끈 사용자는 제외. 실패해도 공지는 이미 저장됨(인앱으로 확인 가능).
    const pushUids = await filterAnnouncementOptIns(db, recipientUids);
    let pushResult = { sent: 0 };
    try {
      if (pushUids.length > 0) {
        pushResult = await sendPushToUsers(db, pushUids, {
          title: `[공지] ${input.title}`,
          body: input.body,
          url: "/dashboard",
          tag: `announcement:${ref.id}`,
        });
      }
    } catch (pushError) {
      console.error("announcement push failed:", pushError);
    }

    return NextResponse.json({ success: true, id: ref.id, recipients: recipientUids.length, pushed: pushResult.sent });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

/** 공지 수신(announcements)을 켠 사용자 uid만 남긴다. */
async function filterAnnouncementOptIns(
  db: ReturnType<typeof getAdminDb>,
  uids: string[],
): Promise<string[]> {
  const unique = [...new Set(uids)].filter(Boolean);
  if (unique.length === 0) return [];
  const result: string[] = [];
  for (let i = 0; i < unique.length; i += 300) {
    const refs = unique.slice(i, i + 300).map((uid) => db.collection(COLLECTIONS.USERS).doc(uid));
    const snaps = await db.getAll(...refs);
    snaps.forEach((snap) => {
      const data = snap.data();
      if (!data?.isActive) return;
      const prefs: NotificationPrefs = resolveNotificationPrefs(data.notificationPrefs);
      if (prefs.announcements) result.push(snap.id);
    });
  }
  return result;
}
