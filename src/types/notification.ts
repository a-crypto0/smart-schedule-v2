// src/types/notification.ts
// 앱 푸시 알림 도메인 타입 — 기기 토큰 저장, 사용자별 알림 설정.

import type { ISOTimestamp } from "./common";

/** 사용자별 알림 설정. AppUser.notificationPrefs로 저장(문서 없으면 기본값 적용). */
export interface NotificationPrefs {
  /** 근무 시작 리마인더 수신 여부(worker 대상). */
  shiftReminder: boolean;
  /** 할일 시작 리마인더 수신 여부(담당 인력 대상). */
  todoReminder: boolean;
  /** 전체공지(브로드캐스트) 푸시 수신 여부. */
  announcements: boolean;
  /** 리마인더를 시작 몇 분 전에 보낼지. 0이면 시작 시각에 발송. */
  leadMinutes: number;
}

/** 알림 설정 기본값 — 문서에 notificationPrefs가 없을 때 적용. */
export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  shiftReminder: true,
  todoReminder: true,
  announcements: true,
  leadMinutes: 10,
};

/** notificationPrefs가 없거나 일부 필드가 빠진 문서를 안전한 기본값으로 병합. */
export function resolveNotificationPrefs(prefs?: Partial<NotificationPrefs> | null): NotificationPrefs {
  return {
    shiftReminder: prefs?.shiftReminder ?? DEFAULT_NOTIFICATION_PREFS.shiftReminder,
    todoReminder: prefs?.todoReminder ?? DEFAULT_NOTIFICATION_PREFS.todoReminder,
    announcements: prefs?.announcements ?? DEFAULT_NOTIFICATION_PREFS.announcements,
    leadMinutes:
      typeof prefs?.leadMinutes === "number" && Number.isFinite(prefs.leadMinutes) && prefs.leadMinutes >= 0
        ? Math.min(Math.round(prefs.leadMinutes), 720)
        : DEFAULT_NOTIFICATION_PREFS.leadMinutes,
  };
}

/**
 * FCM 기기 토큰 문서(pushTokens 컬렉션). 문서 id = 토큰 해시.
 * 서버 전용(rules read/write false) — 클라이언트는 /api/push/register로만 등록.
 */
export interface PushTokenDoc {
  token: string;
  uid: string;
  platform: string;   // "web" 등 (userAgent 요약)
  userAgent: string;
  createdAt: ISOTimestamp;
  lastSeenAt: ISOTimestamp;
}
