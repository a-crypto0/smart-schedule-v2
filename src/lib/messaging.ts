// src/lib/messaging.ts
// 클라이언트 FCM 헬퍼 — 권한 요청, 서비스 워커 등록, 토큰 발급, 포그라운드 수신.
// 서비스 워커는 사용자가 "알림 받기"를 눌렀을 때만 등록된다(기본 미등록).
import { getMessaging, getToken, onMessage, isSupported, type MessagePayload } from "firebase/messaging";
import { app, firebaseConfig } from "@/lib/firebase";

const VAPID_KEY = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY;
const SW_SCOPE = "/firebase-cloud-messaging-push-scope";

/** 이 브라우저가 웹 푸시를 지원하는지(iOS는 홈 화면 설치 PWA에서만 지원). */
export async function isPushSupported(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (!("serviceWorker" in navigator) || !("Notification" in window) || !("PushManager" in window)) return false;
  try {
    return await isSupported();
  } catch {
    return false;
  }
}

/** 현재 알림 권한 상태. */
export function pushPermission(): NotificationPermission | "unsupported" {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission;
}

async function registerMessagingServiceWorker(): Promise<ServiceWorkerRegistration> {
  const params = new URLSearchParams({
    apiKey: firebaseConfig.apiKey ?? "",
    authDomain: firebaseConfig.authDomain ?? "",
    projectId: firebaseConfig.projectId ?? "",
    messagingSenderId: firebaseConfig.messagingSenderId ?? "",
    appId: firebaseConfig.appId ?? "",
  });
  return navigator.serviceWorker.register(`/firebase-messaging-sw.js?${params.toString()}`, { scope: SW_SCOPE });
}

/**
 * 권한을 요청하고 FCM 토큰을 발급한다.
 * 미지원/거부/VAPID 미설정이면 null을 반환한다(호출부에서 사유 안내).
 */
export async function requestPushToken(): Promise<string | null> {
  if (!(await isPushSupported())) return null;
  if (!VAPID_KEY) {
    console.warn("messaging: NEXT_PUBLIC_FIREBASE_VAPID_KEY 미설정 — 푸시 토큰을 발급할 수 없습니다.");
    return null;
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return null;

  const registration = await registerMessagingServiceWorker();
  const messaging = getMessaging(app);
  const token = await getToken(messaging, { vapidKey: VAPID_KEY, serviceWorkerRegistration: registration });
  return token || null;
}

/** 포그라운드(앱 열림) 상태에서 도착하는 메시지 구독. 반환값은 구독 해제 함수. */
export function onForegroundMessage(handler: (payload: MessagePayload) => void): () => void {
  if (typeof window === "undefined") return () => {};
  let unsub = () => {};
  isSupported()
    .then((supported) => {
      if (!supported) return;
      unsub = onMessage(getMessaging(app), handler);
    })
    .catch(() => {});
  return () => unsub();
}
