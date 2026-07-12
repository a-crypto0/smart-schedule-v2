/* eslint-env node */
/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS 시드 스크립트 */

// e2e 에뮬레이터에 테스트 계정·데이터를 시드한다.
// firebase emulators:exec(auth,firestore) 안에서 실행 — FIRESTORE_EMULATOR_HOST /
// FIREBASE_AUTH_EMULATOR_HOST가 세팅된 상태를 전제한다.
const { getApps, initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore } = require("firebase-admin/firestore");

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  console.error("에뮬레이터 환경이 아닙니다. npm run test:e2e:emulator로 실행하세요.");
  process.exit(1);
}

if (!getApps().length) initializeApp({ projectId: process.env.GCLOUD_PROJECT || "demo-e2e" });

async function main() {
  const auth = getAuth();
  const db = getFirestore();
  const now = new Date().toISOString();

  // 관리자 계정 (로그인용) — 멱등 처리.
  let uid;
  try {
    uid = (await auth.getUserByEmail("admin@center.local")).uid;
    await auth.updateUser(uid, { password: "test1234", disabled: false });
  } catch {
    uid = (await auth.createUser({ email: "admin@center.local", password: "test1234", emailVerified: true })).uid;
  }

  await db.collection("users").doc(uid).set({
    loginId: "admin", name: "관리자", role: "admin", roles: ["admin"],
    email: "admin@center.local", isActive: true, createdAt: now,
  });
  // 배정 가능한 지원인력 + 대상자 (근무 추가 시나리오용).
  await db.collection("users").doc("worker-e2e").set({
    loginId: "worker", name: "인력", role: "worker", roles: ["worker"],
    email: "worker@center.local", isActive: true, createdAt: now,
  });
  await db.collection("clients").doc("client-e2e").set({
    name: "대상자", assignedStaffIds: [uid, "worker-e2e"], isActive: true, createdAt: now,
  });

  console.log("[seed-e2e] admin uid =", uid);
}

main().catch((error) => {
  console.error("[seed-e2e] 실패:", error);
  process.exit(1);
});
