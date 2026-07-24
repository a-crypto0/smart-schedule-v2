// src/lib/firebase.ts
import { getApps, initializeApp } from "firebase/app";
import { getAuth, connectAuthEmulator } from "firebase/auth";
import {
  type Firestore,
  getFirestore,
  initializeFirestore,
  connectFirestoreEmulator,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
} from "firebase/firestore";

// e2e 전용: NEXT_PUBLIC_USE_FIREBASE_EMULATOR=1일 때만 로컬 에뮬레이터에 연결한다.
// 프로덕션·프리뷰에는 이 플래그가 없으므로 동작이 전혀 바뀌지 않는다.
const USE_EMULATOR = process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATOR === "1";
const USE_PERSISTENT_CACHE = process.env.NEXT_PUBLIC_FIRESTORE_PERSISTENT_CACHE === "1";
const AUTH_EMULATOR_HOST = process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099";
const FIRESTORE_EMULATOR_HOST = process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8085";

export const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

export const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];

export const auth = getAuth(app);
if (USE_EMULATOR) {
  try { connectAuthEmulator(auth, `http://${AUTH_EMULATOR_HOST}`, { disableWarnings: true }); } catch { /* 중복 연결 무시 */ }
}

/**
 * Firestore 읽기 비용 최적화.
 * 공유 PC의 데이터 잔존을 피하기 위해 기본값은 메모리 캐시다.
 * 개인 전용 기기에서 NEXT_PUBLIC_FIRESTORE_PERSISTENT_CACHE=1을 명시한 경우에만
 * IndexedDB 영속 로컬 캐시(멀티탭)를 사용한다.
 * SSR/빌드(Node)에는 IndexedDB가 없으므로 기본 getFirestore로 폴백한다.
 */
function createDb(): Firestore {
  if (typeof window === "undefined") return getFirestore(app);
  if (USE_EMULATOR) {
    // 에뮬레이터 모드에서는 영속 캐시 없이 단순 연결(결정적 테스트).
    const emulatorDb = getFirestore(app);
    const separatorIndex = FIRESTORE_EMULATOR_HOST.lastIndexOf(":");
    const host = separatorIndex > -1 ? FIRESTORE_EMULATOR_HOST.slice(0, separatorIndex) : FIRESTORE_EMULATOR_HOST;
    const port = separatorIndex > -1 ? Number(FIRESTORE_EMULATOR_HOST.slice(separatorIndex + 1)) : 8085;
    try { connectFirestoreEmulator(emulatorDb, host, port); } catch { /* 중복 연결 무시 */ }
    return emulatorDb;
  }
  try {
    return initializeFirestore(app, {
      localCache: USE_PERSISTENT_CACHE
        ? persistentLocalCache({ tabManager: persistentMultipleTabManager() })
        : memoryLocalCache(),
    });
  } catch {
    // 이미 초기화됨(HMR/중복 import) 또는 영속 캐시 사용 불가 환경 → 안전 폴백.
    return getFirestore(app);
  }
}

export const db = createDb();
