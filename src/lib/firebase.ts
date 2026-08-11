// src/lib/firebase.ts
import { getApps, initializeApp } from "firebase/app";
import { getAuth, connectAuthEmulator } from "firebase/auth";
import {
  type Firestore,
  CACHE_SIZE_UNLIMITED,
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
// (그런 배포는 NEXT_PUBLIC_CLEAR_CACHE_ON_LOGOUT=1도 함께 켜서 로그아웃 시 캐시를 비운다.)
const USE_PERSISTENT_CACHE = process.env.NEXT_PUBLIC_FIRESTORE_PERSISTENT_CACHE !== "0";
/**
 * 로그아웃 시 IndexedDB 캐시를 비울지 — **기본 꺼짐**(opt-in).
 *
 * 캐시를 비우면 재로그인마다 모든 리스너 결과를 전량 재읽기하므로 일일 읽기량이 크게 늘어난다.
 * 개인 기기 위주 운영에서는 비울 이유가 없어 기본을 유지로 두고, 공유 PC 배포만 켠다.
 */
const CLEAR_CACHE_ON_LOGOUT = process.env.NEXT_PUBLIC_CLEAR_CACHE_ON_LOGOUT === "1";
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
        ? persistentLocalCache({
            tabManager: persistentMultipleTabManager(),
            // 기본 상한 40MB는 근무 수만 건 규모에 부족해 LRU 축출이 일어나고,
            // 축출된 문서는 다음 조회에서 서버 재읽기(=재과금)가 된다. 상한을 없앤다.
            cacheSizeBytes: CACHE_SIZE_UNLIMITED,
          })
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
 *
 * `NEXT_PUBLIC_CLEAR_CACHE_ON_LOGOUT=1`이 아닐 때는 **아무것도 하지 않는다** —
 * 캐시를 유지해 재로그인 시 전량 재읽기를 피하는 것이 기본 동작이다.
 */
export async function clearFirestoreCache(): Promise<void> {
  if (typeof window === "undefined" || !USE_PERSISTENT_CACHE) return;
  if (!CLEAR_CACHE_ON_LOGOUT) return;
  try {
    await terminate(db);
    await clearIndexedDbPersistence(db);
  } catch {
    // 다른 탭이 캐시를 잡고 있거나 영속 캐시가 아닌 환경 — 로그아웃 자체는 계속 진행한다.
  }
}
