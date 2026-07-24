// src/types/user.ts
// 계정·역할·인력 디렉터리 타입.

import type { ISOTimestamp } from "./common";
import type { NotificationPrefs } from "./notification";

// admin = 센터장/팀장, staff = 사회복지사(낮 근무), coach = 주거코치(야간 격일제), worker = 지원인력(대상자 1:1)
export type UserRole = "admin" | "staff" | "coach" | "worker";

export interface AppUser {
  uid: string;
  loginId: string;
  name: string;
  // 대표 역할(표시/하위호환용). roles[0]과 동일하게 유지한다.
  role: UserRole;
  // 보유한 모든 역할. 겸직(예: 주거코치 + 지원인력)을 지원한다.
  // 레거시 문서는 roles가 없을 수 있으며 그 경우 [role]로 해석한다(getUserRoles 참고).
  roles?: UserRole[];
  email: string;     // loginId@center.local (Firebase Auth virtual email)
  isActive: boolean;
  // true면 첫 로그인(또는 관리자 초기화) 후 본인이 비밀번호를 변경할 때까지 강제한다.
  mustChangePassword?: boolean;
  // 자가 회원가입 승인 상태. "pending"이면 Auth 계정도 disabled라 로그인 불가.
  // 관리자 생성 계정·레거시 문서는 필드가 없으며 승인된 것으로 취급한다.
  approvalStatus?: "pending" | "approved";
  approvedAt?: ISOTimestamp;
  approvedBy?: string; // 승인한 관리자 uid
  // 지원인력 소속(제공기관). 한 사람이 여러 대상자를 담당하며 여러 기관에 소속될 수 있어 배열이다.
  organizations?: string[];
  // 근무표 작성 시 참고할 자유 메모(예: "수요일은 17시까지만 근무 가능"). 관리자가 편집, 사회복지사가 열람.
  memo?: string;
  // 사회복지사 소속 팀(복수 가능). 관리자만 지정. 팀 단위 열람 범위를 정한다.
  teams?: string[];
  // 앱 푸시 알림 설정(근무/할일 리마인더·공지 수신). 없으면 DEFAULT_NOTIFICATION_PREFS로 해석.
  notificationPrefs?: NotificationPrefs;
  // 캘린더 구독(ICS) 개인 비밀 토큰. 사회복지사만 발급. 서버가 생성/재발급.
  calendarFeedToken?: string;
  // 공지 마지막 확인 시각. 이 시각 이후 생성된 공지가 "안 읽음"으로 표시된다.
  announcementsReadAt?: ISOTimestamp;
  createdAt: ISOTimestamp;
}

export interface Worker {
  id: string;
  name: string;
  role: UserRole;
  roles?: UserRole[];
  isActive: boolean;
  // AppUser에서 denormalize 없이 그대로 전달되는 소속/메모(디렉터리 표시용).
  organizations?: string[];
  memo?: string;
  createdAt: ISOTimestamp;
}
