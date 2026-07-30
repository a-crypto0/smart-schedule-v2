// src/services/announcement.service.ts
// 전체공지 구독(수신자 본인) + 발송 + 확인 시각 갱신. 발송/확인은 서버 경계만.
import { collection, limit, onSnapshot, orderBy, query, where, type Unsubscribe } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import type { Announcement, AnnouncementInput } from "@/types";
import { getRequiredIdToken } from "./api-client";
import { notifySubscriptionError } from "@/utils/subscriptionError";

/** 내가 수신자인 공지 구독(최신순, 최대 50건). */
export function subscribeMyAnnouncements(uid: string, cb: (items: Announcement[]) => void): Unsubscribe {
  const q = query(
    collection(db, COLLECTIONS.ANNOUNCEMENTS),
    where("recipientUids", "array-contains", uid),
    orderBy("createdAt", "desc"),
    limit(50),
  );
  return onSnapshot(
    q,
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Announcement))),
    (err) => notifySubscriptionError("subscribeMyAnnouncements", err),
  );
}

export async function sendAnnouncement(input: AnnouncementInput): Promise<void> {
  const token = await getRequiredIdToken();
  const response = await fetch("/api/announcements", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Failed to send announcement");
  }
}

/** 공지 확인 시각을 지금으로 갱신(이후 새 공지만 안 읽음 표시). */
export async function markAnnouncementsRead(): Promise<void> {
  const token = await getRequiredIdToken();
  const response = await fetch("/api/announcements/read", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Failed to mark read");
  }
}
