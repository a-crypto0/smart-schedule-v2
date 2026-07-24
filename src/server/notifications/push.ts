// src/server/notifications/push.ts
// FCM 발송 공용 헬퍼 — uid 목록 → 기기 토큰 조회 → 멀티캐스트 발송 → 무효 토큰 정리.
// 리마인더 디스패처와 공지 발송이 공유한다.
import { createHash } from "crypto";
import type { Firestore } from "@/server/firebase/firestore";
import { getAdminMessaging } from "@/server/firebase/messaging";
import { COLLECTIONS } from "@/constants";

/** pushTokens 문서 id — 토큰 원문 노출을 피하려 sha256 해시를 문서 키로 쓴다. */
export function pushTokenDocId(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export interface PushPayload {
  title: string;
  body: string;
  /** 클릭 시 이동 경로(서비스 워커 notificationclick에서 사용). */
  url?: string;
  /** 같은 tag는 알림을 대체(중복 알림 방지). */
  tag?: string;
}

const IN_QUERY_CHUNK = 10;

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** uid 목록의 모든 기기 토큰을 조회한다(중복 제거). */
export async function collectTokensForUsers(db: Firestore, uids: string[]): Promise<string[]> {
  const unique = [...new Set(uids)].filter(Boolean);
  if (unique.length === 0) return [];
  const tokens = new Set<string>();
  for (const ids of chunk(unique, IN_QUERY_CHUNK)) {
    const snap = await db.collection(COLLECTIONS.PUSH_TOKENS).where("uid", "in", ids).get();
    snap.forEach((doc) => {
      const token = doc.data()?.token;
      if (typeof token === "string" && token) tokens.add(token);
    });
  }
  return [...tokens];
}

const INVALID_TOKEN_CODES = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
  "messaging/invalid-argument",
]);

/**
 * uid 목록에게 푸시를 보낸다. 발송 성공/실패 수를 반환하고,
 * 등록 해제된(무효) 토큰은 pushTokens에서 삭제한다.
 */
export async function sendPushToUsers(
  db: Firestore,
  uids: string[],
  payload: PushPayload,
): Promise<{ sent: number; failed: number; tokens: number }> {
  const tokens = await collectTokensForUsers(db, uids);
  if (tokens.length === 0) return { sent: 0, failed: 0, tokens: 0 };

  const messaging = getAdminMessaging();
  const url = payload.url ?? "/dashboard";
  let sent = 0;
  let failed = 0;
  const invalidTokens: string[] = [];

  // sendEachForMulticast는 최대 500개 토큰까지 한 번에 처리한다.
  for (const batch of chunk(tokens, 500)) {
    const response = await messaging.sendEachForMulticast({
      tokens: batch,
      notification: { title: payload.title, body: payload.body },
      webpush: {
        notification: {
          title: payload.title,
          body: payload.body,
          icon: "/icons/icon-192.png",
          badge: "/icons/icon-192.png",
          ...(payload.tag && { tag: payload.tag }),
        },
        fcmOptions: { link: url },
        data: { url },
      },
      data: { url },
    });
    response.responses.forEach((res, index) => {
      if (res.success) {
        sent += 1;
      } else {
        failed += 1;
        const code = res.error?.code;
        if (code && INVALID_TOKEN_CODES.has(code)) invalidTokens.push(batch[index]);
      }
    });
  }

  if (invalidTokens.length > 0) {
    await Promise.all(
      invalidTokens.map((token) => db.collection(COLLECTIONS.PUSH_TOKENS).doc(pushTokenDocId(token)).delete()),
    );
  }

  return { sent, failed, tokens: tokens.length };
}
