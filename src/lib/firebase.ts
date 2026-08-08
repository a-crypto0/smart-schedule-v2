// src/lib/firebase.ts
import { getApps, initializeApp } from "firebase/app";
import { getAuth, connectAuthEmulator } from "firebase/auth";
import {
  type Firestore,
  getFirestore,
  initializeFirestore,
  connectFirestoreEmulator,
  clearIndexedDbPersistence,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
} from "firebase/firestore";

// e2e 전용: NEXT_PUBLIC_USE_FIREBASE_EMULATOR=1일 때만 로컬 에뮬레이터에 연결한다.
// 프로덕션·프리뷰에는 이 플래그가 없으므로 동작이 전혀 바뀌지 않는다.
const USE_EMULATOR = process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATOR === "1";
// 영속 캐시는 읽기 비용 절감의 핵심이라 기본 활성화한다.
// 공유 PC 등 잔존 데이터가 문제되는 배포는 NEXT_PUBLIC_FIRESTORE_PERSISTENT_CACHE=0으로 끈다.
// (로그아웃 시 auth-context가 IndexedDB 캐시를 비운다.)
const USE_PERSISTENT_CACHE = process.env.NEXT_PUBLIC_FIRESTORE_PERSISTENT_CACHE !== "0";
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

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];

export const auth = getAuth(app);
if (USE_EMULATOR) {
  try { connectAuthEmulator(auth, `http://${AUTH_EMULATOR_HOST}`, { disableWarnings: true }); } catch { /* 중복 연결 무시 */ }
}

/**
 * Firestore 읽기 비용 최적화.
 * 기본은 IndexedDB 영속 로컬 캐시(멀티탭)다 — 새로고침·탭 이동·재방문에서 변경된 문서만
 * 서버에서 다시 읽으므로 일일 읽기량이 크게 줄어든다.
 * 공유 PC 정책이 필요한 배포는 NEXT_PUBLIC_FIRESTORE_PERSISTENT_CACHE=0으로 메모리 캐시를 쓴다.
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

/**
 * 로그아웃 시 IndexedDB 영속 캐시를 비운다(공유 PC 데이터 잔존 방지).
 * clearIndexedDbPersistence는 terminate 이후에만 호출할 수 있고, terminate한 인스턴스는
 * 다시 쓸 수 없다 → 호출부는 이 함수 뒤에 하드 내비게이션으로 앱을 새로 띄워야 한다.
 * 메모리 캐시 모드이거나 다른 탭이 열려 있으면 실패할 수 있는데, 그때는 조용히 넘어간다.
 */
export async function clearFirestoreCache(): Promise<void> {
  if (typeof window === "undefined" || !USE_PERSISTENT_CACHE) return;
  try {
    await terminate(db);
    await clearIndexedDbPersistence(db);
  } catch {
    // 다른 탭이 캐시를 잡고 있거나 영속 캐시가 아닌 환경 — 로그아웃 자체는 계속 진행한다.
  }
}
