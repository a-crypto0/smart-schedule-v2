// src/types/announcement.ts
// 전체공지(브로드캐스트) 도메인 타입. 대상자별 담당 인력 또는 센터 전체에 공지 + 푸시.

import type { ISOTimestamp } from "./common";

export type AnnouncementTarget = "client" | "center";

export interface Announcement {
  id: string;
  title: string;
  body: string;
  /** "client" = 특정 대상자 담당 인력, "center" = 센터 전체 활성 인력. */
  targetType: AnnouncementTarget;
  /** targetType "client"일 때 대상자 id(+표시용 이름). */
  clientId?: string | null;
  clientName?: string;
  /** 발송 시점에 확정된 수신자 uid 목록(가시성·중복 방지의 정본). */
  recipientUids: string[];
  createdBy: string;
  createdByName: string;
  createdAt: ISOTimestamp;
}

/** 공지 작성 입력(서버 검증·클라이언트 전송 공유). */
export interface AnnouncementInput {
  title: string;
  body: string;
  targetType: AnnouncementTarget;
  clientId?: string;
}

export const ANNOUNCEMENT_TITLE_MAX = 80;
export const ANNOUNCEMENT_BODY_MAX = 2000;
