// src/lib/firestore.ts
// 브라우저 Firestore 인스턴스와 영속 캐시 비우기. 서비스(`services/*`)가 정적으로 import한다 — 데이터를 그리는 화면만 싣는다.
//
// ⚠️ 루트 틀(`features/app-shell/AppProviders` → `lib/auth-context`)과 로그인·가입·약관·설명서 화면은 이 모듈을
// **정적으로 import하지 않는다** — auth-context가 사용자 문서를 읽을 때 `import()`로 부른다(U01). 구조 테스트
// `src/architecture/initial-load.test.ts`가 그 화면들의 정적 import 그래프에 이 모듈·`firebase/firestore`가 없는지 막는다.
import {
  type Firestore,
  CACHE_SIZE_UNLIMITED,
  getFirestore,
  initializeFirestore,
  connectFirestoreEmulator,
  clearIndexedDbPersistence,
  doc,
  getDoc,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
} from "firebase/firestore";
import { firebaseApp, USE_FIREBASE_EMULATOR } from "./firebase";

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
const FIRESTORE_EMULATOR_HOST = process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8085";

/**
 * Firestore 읽기 비용 최적화.
 * 기본은 IndexedDB 영속 로컬 캐시(멀티탭)다 — 새로고침·탭 이동·재방문에서 변경된 문서만
 * 서버에서 다시 읽으므로 일일 읽기량이 크게 줄어든다.
 * 공유 PC 정책이 필요한 배포는 NEXT_PUBLIC_FIRESTORE_PERSISTENT_CACHE=0으로 메모리 캐시를 쓴다.
 * SSR/빌드(Node)에는 IndexedDB가 없으므로 기본 getFirestore로 폴백한다.
 */
function createDb(): Firestore {
  if (typeof window === "undefined") return getFirestore(firebaseApp);
  if (USE_FIREBASE_EMULATOR) {
    // 에뮬레이터 모드에서는 영속 캐시 없이 단순 연결(결정적 테스트).
    const emulatorDb = getFirestore(firebaseApp);
    const separatorIndex = FIRESTORE_EMULATOR_HOST.lastIndexOf(":");
    const host = separatorIndex > -1 ? FIRESTORE_EMULATOR_HOST.slice(0, separatorIndex) : FIRESTORE_EMULATOR_HOST;
    const port = separatorIndex > -1 ? Number(FIRESTORE_EMULATOR_HOST.slice(separatorIndex + 1)) : 8085;
    try { connectFirestoreEmulator(emulatorDb, host, port); } catch { /* 중복 연결 무시 */ }
    return emulatorDb;
  }
  try {
    return initializeFirestore(firebaseApp, {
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
    return getFirestore(firebaseApp);
  }
}

export const db = createDb();

/**
 * 로그인한 사람의 사용자 문서(`users/{uid}`) 1건 — 읽기 1. 로그인 상태 확정(`lib/auth-context`)이 `import()`로 이 모듈을 부를 때 쓴다.
 * auth-context가 `firebase/firestore` 패키지를 직접 `import()`하면 패키지 전체가 namespace로 묶여 트리 셰이킹이 풀린다 —
 * 근무표처럼 Firestore를 정적으로 싣는 화면의 청크가 오히려 커졌다(+11kB, 빌드로 확인). 그래서 쓰는 함수만 여기서 꺼낸다.
 */
export function getUserDocument(uid: string) {
  return getDoc(doc(db, "users", uid));
}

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
