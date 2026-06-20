// src/lib/firebase.ts
import { getApps, initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import {
  type Firestore,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from "firebase/firestore";

export const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];

export const auth = getAuth(app);

/**
 * Firestore 읽기 비용 최적화.
 * 브라우저에서는 IndexedDB 영속 로컬 캐시(멀티탭)를 사용해, 이미 받은 문서의
 * 재마운트·월 재이동·새로고침·동시 중복 리스너를 서버 재읽기 없이 캐시에서 제공한다.
 * (서버에서 실제로 가져온 문서만 읽기로 과금되므로 무료 한도 절감 효과가 크다.)
 * SSR/빌드(Node)에는 IndexedDB가 없으므로 기본 getFirestore로 폴백한다.
 */
function createDb(): Firestore {
  if (typeof window === "undefined") return getFirestore(app);
  try {
    return initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
  } catch {
    // 이미 초기화됨(HMR/중복 import) 또는 영속 캐시 사용 불가 환경 → 안전 폴백.
    return getFirestore(app);
  }
}

export const db = createDb();
