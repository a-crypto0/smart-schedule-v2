// scripts/lib/firebaseAdmin.ts
// 운영 스크립트용 Firebase Admin 부트스트랩.
//
// 예전에는 이 15줄이 마이그레이션 스크립트마다 복사돼 있었다(8벌). 복사본에는
// `src/server/firebase/admin.ts`가 가진 에뮬레이터 분기가 빠져 있어서, **어떤
// 마이그레이션도 에뮬레이터에서 dry-run할 수 없었다** — 실제 프로젝트에 붙이는 것
// 말고는 검증할 방법이 없었다는 뜻이다. 여기로 모으면서 그 분기를 함께 가져온다.
//
// 붙기 전에 대상(프로젝트 또는 에뮬레이터)을 먼저 출력하고, 설정한 프로젝트와 서비스 계정 키의 프로젝트가 다르면
// 멈춘다(B5-021 · A7-011, scripts/lib/firebaseTarget.js). 큰 읽기 앞의 `--yes` 확인은 그대로다(confirmEstimatedReads).
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import firebaseTarget from "./firebaseTarget.js";

function resolveProjectId(): string | undefined {
  return process.env.FIREBASE_PROJECT_ID ?? process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
}

function buildCredential() {
  const serviceAccountKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (serviceAccountKey) return cert(JSON.parse(serviceAccountKey));

  const projectId = resolveProjectId();
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (projectId && clientEmail && privateKey) return cert({ projectId, clientEmail, privateKey });

  throw new Error(
    "Firebase Admin credentials are missing. Set FIREBASE_SERVICE_ACCOUNT_KEY or FIREBASE_PROJECT_ID/FIREBASE_CLIENT_EMAIL/FIREBASE_PRIVATE_KEY.",
  );
}

/**
 * 스크립트용 Firestore 핸들. 앱(`src/server/firebase/admin.ts`)과 같은 규칙이다 —
 * `FIRESTORE_EMULATOR_HOST`가 있으면 자격증명 없이 projectId만으로 붙는다.
 */
export function getMigrationDb(): Firestore {
  if (getApps().length === 0) {
    firebaseTarget.announceFirebaseTarget(process.env);
    const projectId = resolveProjectId();
    if (process.env.FIRESTORE_EMULATOR_HOST) {
      initializeApp({ projectId: projectId ?? "demo-emulator" });
    } else {
      initializeApp({ credential: buildCredential(), projectId });
    }
  }
  return getFirestore();
}
