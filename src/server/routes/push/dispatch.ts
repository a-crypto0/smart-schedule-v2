// src/server/routes/push/dispatch.ts
// 근무/할일 리마인더 발송 디스패처. GitHub Actions 예약 워크플로(5분 간격)가
// x-cron-secret 헤더로 호출한다. 사용자 토큰 인증이 아니라 공유 시크릿으로 보호한다.
//
// 동작: 지금(KST) 기준 임박한 근무/할일을 조회 → 수신자별 후보 생성 →
//   선정(selectDueReminders) → notificationDispatchLog로 멱등 클레임 → FCM 발송.
import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/server/firebase/admin";
import { sendPushToUsers } from "@/server/notifications/push";
import {
  kstDateOf,
  kstDateTimeToMs,
  selectDueReminders,
  type ReminderCandidate,
} from "@/domain/notifications/reminderDispatch";
import { resolveNotificationPrefs, type NotificationPrefs } from "@/types";
import { COLLECTIONS } from "@/constants";

export const runtime = "nodejs";

// 최대 lead time(12h)을 고려해 오늘+내일 KST 날짜를 조회 대상으로 삼는다.
const MAX_LEAD_MS = 12 * 60 * 60 * 1000;

interface EventRow {
  id: string;
  date: string;
  startTime: string;
  recipients: string[];
  title: string;
  body: string;
  type: "shift" | "todo";
}

export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const provided = request.headers.get("x-cron-secret");
  if (!secret || provided !== secret) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const db = getAdminDb();
    const nowMs = Date.now();
    const dates = [...new Set([kstDateOf(nowMs), kstDateOf(nowMs + MAX_LEAD_MS)])];

    // 1) 근무·할일 조회(오늘·내일 KST).
    const [scheduleSnap, todoSnap] = await Promise.all([
      db.collection(COLLECTIONS.SCHEDULES).where("date", "in", dates).get(),
      db.collection(COLLECTIONS.TODOS).where("date", "in", dates).get(),
    ]);

    const events: EventRow[] = [];

    scheduleSnap.forEach((doc) => {
      const s = doc.data();
      if (typeof s?.startTime !== "string" || typeof s?.workerId !== "string") return;
      events.push({
        id: doc.id,
        date: s.date,
        startTime: s.startTime,
        recipients: [s.workerId],
        title: "근무 시작 알림",
        body: `${s.startTime} ${s.clientName ?? ""} ${s.service ?? ""}`.trim(),
        type: "shift",
      });
    });

    // 할일 → 담당 인력(clientId → assignedStaffIds). 센터 공통(clientId=null)·시간 없는 할일은 제외.
    const todoDocs = todoSnap.docs.filter((doc) => {
      const t = doc.data();
      return typeof t?.startTime === "string" && typeof t?.clientId === "string";
    });
    const clientIds = [...new Set(todoDocs.map((doc) => doc.data().clientId as string))];
    const clientAssignees = new Map<string, string[]>();
    await Promise.all(
      clientIds.map(async (cid) => {
        const snap = await db.collection(COLLECTIONS.CLIENTS).doc(cid).get();
        const ids = snap.data()?.assignedStaffIds;
        clientAssignees.set(cid, Array.isArray(ids) ? ids.filter((x) => typeof x === "string") : []);
      }),
    );
    todoDocs.forEach((doc) => {
      const t = doc.data();
      const recipients = clientAssignees.get(t.clientId as string) ?? [];
      if (recipients.length === 0) return;
      events.push({
        id: doc.id,
        date: t.date,
        startTime: t.startTime,
        recipients,
        title: "할 일 알림",
        body: `${t.startTime} ${t.clientName ?? ""} · ${t.content ?? ""}`.trim(),
        type: "todo",
      });
    });

    if (events.length === 0) return NextResponse.json({ success: true, sent: 0 });

    // 2) 수신자 알림 설정 로드.
    const uids = [...new Set(events.flatMap((e) => e.recipients))];
    const prefsByUid = new Map<string, NotificationPrefs>();
    await Promise.all(
      chunk(uids, 300).map(async (batch) => {
        const refs = batch.map((uid) => db.collection(COLLECTIONS.USERS).doc(uid));
        const snaps = await db.getAll(...refs);
        snaps.forEach((snap) => {
          const data = snap.data();
          if (data?.isActive) {
            prefsByUid.set(snap.id, resolveNotificationPrefs(data.notificationPrefs));
          }
        });
      }),
    );

    // 3) 후보 생성.
    const candidates: ReminderCandidate[] = [];
    for (const event of events) {
      const startMs = kstDateTimeToMs(event.date, event.startTime);
      const url = event.type === "shift" ? "/calendar" : "/calendar";
      for (const uid of event.recipients) {
        const prefs = prefsByUid.get(uid);
        if (!prefs) continue; // 비활성/미존재 사용자
        candidates.push({
          dispatchKey: `${event.type}:${event.id}:${uid}`,
          type: event.type,
          eventId: event.id,
          uid,
          startMs,
          title: event.title,
          body: event.body,
          url,
          leadMinutes: prefs.leadMinutes,
          enabled: event.type === "shift" ? prefs.shiftReminder : prefs.todoReminder,
        });
      }
    }

    const due = selectDueReminders(candidates, nowMs);

    // 4) 멱등 클레임 + 발송. 로그 문서를 create(존재 시 실패)해 중복 발송을 막는다.
    const nowIso = new Date(nowMs).toISOString();
    let sent = 0;
    for (const c of due) {
      const ref = db.collection(COLLECTIONS.NOTIFICATION_DISPATCH_LOG).doc(c.dispatchKey);
      try {
        await ref.create({ type: c.type, eventId: c.eventId, uid: c.uid, sentAt: nowIso });
      } catch {
        continue; // 이미 발송됨(ALREADY_EXISTS)
      }
      const result = await sendPushToUsers(db, [c.uid], {
        title: c.title,
        body: c.body,
        url: c.url,
        tag: c.dispatchKey,
      });
      sent += result.sent;
    }

    return NextResponse.json({ success: true, candidates: candidates.length, due: due.length, sent });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "dispatch-failed" },
      { status: 500 },
    );
  }
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
