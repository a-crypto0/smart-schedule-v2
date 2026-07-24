// src/services/push-token.service.ts
// 기기 토큰 등록 + 알림 설정 저장 서비스. 서버 경계(/api/push/register)만 사용.
import { getRequiredIdToken } from "./api-client";
import { requestPushToken } from "@/lib/messaging";
import type { NotificationPrefs } from "@/types";

async function postRegister(body: { token?: string; prefs?: Partial<NotificationPrefs> }): Promise<void> {
  const authToken = await getRequiredIdToken();
  const response = await fetch("/api/push/register", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Failed to register push");
  }
}

/**
 * 이 기기에서 푸시 알림을 켠다. 권한 요청 → 토큰 발급 → 서버 등록.
 * 반환 token이 null이면 미지원/거부(설정만 저장됨).
 */
export async function enablePushOnThisDevice(prefs?: Partial<NotificationPrefs>): Promise<{ token: string | null }> {
  const token = await requestPushToken();
  await postRegister({ ...(token ? { token } : {}), ...(prefs ? { prefs } : {}) });
  return { token };
}

/** 알림 설정만 저장(토큰 없이). */
export async function saveNotificationPrefs(prefs: Partial<NotificationPrefs>): Promise<void> {
  await postRegister({ prefs });
}
