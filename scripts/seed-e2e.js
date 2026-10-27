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
  let staffUid;
  try {
    staffUid = (await auth.getUserByEmail("staff@center.local")).uid;
    await auth.updateUser(staffUid, { password: "test1234", disabled: false });
  } catch {
    staffUid = (await auth.createUser({ email: "staff@center.local", password: "test1234", emailVerified: true })).uid;
  }
  await db.collection("users").doc(staffUid).set({
    loginId: "staff", name: "사회복지사", role: "staff", roles: ["staff"],
    email: "staff@center.local", isActive: true, createdAt: now,
  });
  // 배정 가능한 지원인력 + 대상자 (근무 추가 시나리오용).
  await db.collection("users").doc("worker-e2e").set({
    loginId: "worker", name: "인력", role: "worker", roles: ["worker"],
    email: "worker@center.local", isActive: true, createdAt: now,
  });
  await db.collection("clients").doc("client-e2e").set({
    name: "대상자", assignedStaffIds: [uid, "worker-e2e"], isActive: true, createdAt: now,
  });
  // 사회복지사가 실제로 근무를 저장하려면 대상자에 지원인력도 배정돼 있어야 한다(서버 검증).
  await db.collection("clients").doc("client-staff-e2e").set({
    name: "담당 대상자", assignedStaffIds: [staffUid, "worker-e2e"], isActive: true, createdAt: now,
  });
  await db.collection("clients").doc("client-other-e2e").set({
    name: "미담당 대상자", assignedStaffIds: [], isActive: true, createdAt: now,
  });
  // 2인 동시 지원 시나리오 — 다른 테스트의 근무와 섞이지 않게 대상자를 따로 둔다.
  await db.collection("users").doc("worker2-e2e").set({
    loginId: "worker2", name: "둘째인력", role: "worker", roles: ["worker"],
    email: "worker2@center.local", isActive: true, createdAt: now,
  });
  await db.collection("clients").doc("client-pair-e2e").set({
    name: "두명지원대상자", assignedStaffIds: [uid, "worker-e2e", "worker2-e2e"], isActive: true, createdAt: now,
  });
  await db.collection("clients").doc("client-layout-e2e").set({
    name: "반응형화면검증대상자", assignedStaffIds: [uid], isActive: true, createdAt: now,
  });

  const today = new Date();
  const date = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, "0"), String(today.getDate()).padStart(2, "0")].join("-");
  await db.collection("schedules").doc("schedule-layout-e2e").set({
    date,
    clientId: "client-layout-e2e",
    clientName: "반응형화면검증대상자",
    service: "활동지원",
    workerId: "worker-layout-e2e",
    workerName: "반응형화면검증지원인력",
    startTime: "10:00",
    endTime: "18:00",
    hours: 8,
    bonusHours: 4,
    hasWarning: true,
    note: "반응형 달력 카드 검증",
    createdBy: uid,
    updatedBy: uid,
    createdAt: now,
    updatedAt: now,
  });

  console.log("[seed-e2e] admin uid =", uid, "staff uid =", staffUid);
}

main().catch((error) => {
  console.error("[seed-e2e] 실패:", error);
  process.exit(1);
});
