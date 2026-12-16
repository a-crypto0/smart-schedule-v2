// scripts/lib/scriptCredential.js
/* eslint-env node */
/*
 * 운영 스크립트의 Admin SDK 자격증명 — 서버(`src/server/firebase/admin.ts`)와 같은 순서로 키를 먼저 본다:
 *   1. FIREBASE_SERVICE_ACCOUNT_KEY (JSON 문자열)
 *   2. FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY
 *   3. FIREBASE_ADMIN_CREDENTIAL=gcloud — 키 없이 `gcloud auth application-default login`으로 로그인한 운영자 계정(ADC).
 *      조직 정책이 서비스 계정 키 생성을 막은 프로젝트용(사용자 결정 2026-12-16). 프로젝트 id가 꼭 있어야 한다 —
 *      ADC가 다른 프로젝트를 고르는 것을 막는다. 서버의 키 없는 연결(Vercel OIDC)은 Vercel 함수 안에서만 돈다.
 * 3은 명시적으로만 켠다 — PC에 남은 gcloud 로그인으로 모르는 사이 운영 데이터에 붙지 않게.
 */

function nonEmpty(value) {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

/**
 * @param {{ cert: (value: any) => unknown, applicationDefault: () => unknown }} factory firebase-admin의 cert·applicationDefault
 * @param {Record<string, string | undefined>} [env]
 */
function buildScriptCredential(factory, env = process.env) {
  const serviceAccountKey = nonEmpty(env.FIREBASE_SERVICE_ACCOUNT_KEY);
  if (serviceAccountKey) return factory.cert(JSON.parse(serviceAccountKey));

  const projectId = nonEmpty(env.FIREBASE_PROJECT_ID) ?? nonEmpty(env.NEXT_PUBLIC_FIREBASE_PROJECT_ID);
  const clientEmail = nonEmpty(env.FIREBASE_CLIENT_EMAIL);
  const privateKey = nonEmpty(env.FIREBASE_PRIVATE_KEY)?.replace(/\\n/g, "\n");
  if (projectId && clientEmail && privateKey) return factory.cert({ projectId, clientEmail, privateKey });

  if (nonEmpty(env.FIREBASE_ADMIN_CREDENTIAL) === "gcloud") {
    if (!projectId) {
      throw new Error("FIREBASE_ADMIN_CREDENTIAL=gcloud needs FIREBASE_PROJECT_ID (or NEXT_PUBLIC_FIREBASE_PROJECT_ID).");
    }
    return factory.applicationDefault();
  }

  throw new Error(
    "Firebase Admin credentials are missing. Set FIREBASE_SERVICE_ACCOUNT_KEY, FIREBASE_PROJECT_ID/FIREBASE_CLIENT_EMAIL/FIREBASE_PRIVATE_KEY,"
    + " or FIREBASE_PROJECT_ID with FIREBASE_ADMIN_CREDENTIAL=gcloud after `gcloud auth application-default login`.",
  );
}

module.exports = { buildScriptCredential };
