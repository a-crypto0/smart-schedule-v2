// src/server/firebase/messaging.ts
// Firebase Admin Cloud Messaging(FCM) 접근점. admin.ts의 앱 인스턴스를 재사용한다.
import { getMessaging, type Messaging } from "firebase-admin/messaging";
import { getAdminApp } from "@/server/firebase/admin";

export function getAdminMessaging(): Messaging {
  return getMessaging(getAdminApp());
}
