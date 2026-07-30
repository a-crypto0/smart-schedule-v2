// src/services/calendar-feed.service.ts
// 캘린더 구독(ICS) 토큰 발급/해제. 사회복지사 전용(서버에서 역할 검증).
import { getRequiredIdToken } from "./api-client";

export async function generateCalendarFeedToken(): Promise<string> {
  const token = await getRequiredIdToken();
  const response = await fetch("/api/calendar/feed-token", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Failed to generate feed token");
  }
  const data = await response.json();
  return data.token as string;
}

export async function disableCalendarFeed(): Promise<void> {
  const token = await getRequiredIdToken();
  const response = await fetch("/api/calendar/feed-token", {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Failed to disable feed");
  }
}

/** 구독 URL을 만든다(현재 오리진 기준). */
export function calendarFeedUrl(feedToken: string): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `${origin}/api/calendar/todos/${feedToken}`;
}
