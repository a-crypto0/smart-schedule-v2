// src/lib/firebase.ts
// 브라우저 Firebase 앱과 **Auth만** — 로그인 상태(`lib/auth-context`)와 서버 API 토큰(`services/api-client`)이 쓴다.
//
// Firestore는 여기 두지 않는다(`lib/firestore`). 루트 레이아웃이 모든 화면에서 이 모듈을 읽으므로, 여기서 Firestore를
// 만들면 로그인·가입·약관·설명서 화면의 첫 로드에도 Firestore SDK(≈110kB gzip)가 실렸다(종합분석 B4-007 · U01).
// Firestore는 데이터를 그리는 화면이 서비스로 정적으로 싣고, 로그인 상태 확정(사용자 문서 1건)은 auth-context가 그때 불러온다.
import { getApps, initializeApp } from "firebase/app";
import { getAuth, connectAuthEmulator } from "firebase/auth";

// e2e 전용: NEXT_PUBLIC_USE_FIREBASE_EMULATOR=1일 때만 로컬 에뮬레이터에 연결한다.
// 프로덕션·프리뷰에는 이 플래그가 없으므로 동작이 전혀 바뀌지 않는다.
export const USE_FIREBASE_EMULATOR = process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATOR === "1";
const AUTH_EMULATOR_HOST = process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

export const firebaseApp = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];

export const auth = getAuth(firebaseApp);
if (USE_FIREBASE_EMULATOR) {
  try { connectAuthEmulator(auth, `http://${AUTH_EMULATOR_HOST}`, { disableWarnings: true }); } catch { /* 중복 연결 무시 */ }
}
