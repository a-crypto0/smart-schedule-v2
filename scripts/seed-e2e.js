// scripts/seed-e2e.js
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

  // 이 날짜로 넣는 문서는 `tests/e2e/calendar.emulator.spec.js`의 SEEDED_TODAY_DOCS에도 적는다 — 실행이 자정을 넘으면 테스트가 오늘로 옮긴다.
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

  // ── 역할 조합별 홈·현황(막다른 화면 2-4: A6-004·A6-005·A3-003·A4-001) ──
  const ensureAuthUser = async (email) => {
    try {
      const existing = await auth.getUserByEmail(email);
      await auth.updateUser(existing.uid, { password: "test1234", disabled: false });
      return existing.uid;
    } catch {
      return (await auth.createUser({ email, password: "test1234", emailVerified: true })).uid;
    }
  };

  // 주거코치 전용 — 대상자·근무·할일을 읽지 못한다. 홈은 오늘 내 주거코치 근무를 보여야 한다.
  const coachUid = await ensureAuthUser("coach@center.local");
  await db.collection("users").doc(coachUid).set({
    loginId: "coach", name: "주거코치", role: "coach", roles: ["coach"],
    email: "coach@center.local", isActive: true, createdAt: now,
  });
  await db.collection("houseCoachShifts").doc("coach-shift-e2e").set({
    coachId: coachUid, coachName: "주거코치", date, dayType: "work", shiftCode: "D9",
    startTime: "09:00", endTime: "18:00", isOvernightEnd: false, breakMinutes: 60, note: "",
    createdBy: uid, updatedBy: uid, createdAt: now, updatedAt: now,
  });

  // 주거코치 + 지원인력 겸직 — 담당 대상자에 **다른 지원인력의 근무**가 있어야 한다. 홈 근무 구독이
  // workerId 조건 없이 걸리면 rules가 그 한 건 때문에 쿼리 전체를 거부한다(A6-004).
  const coachWorkerUid = await ensureAuthUser("coachworker@center.local");
  await db.collection("users").doc(coachWorkerUid).set({
    loginId: "coachworker", name: "겸직코치", role: "coach", roles: ["coach", "worker"],
    email: "coachworker@center.local", isActive: true, createdAt: now,
  });
  // 한도·복지부 바우처는 현황 배정 검사용이다 — 겸직은 지난 달 사용량을 받지 않으므로 배정에 이월이 끼면 안 된다.
  await db.collection("clients").doc("client-coachworker-e2e").set({
    name: "겸직담당대상자", assignedStaffIds: [coachWorkerUid, "worker-e2e"], isActive: true, createdAt: now,
    serviceLimits: { 활동지원: 100 }, 활동지원Voucher: { 복지부: 100 },
  });
  // 시간은 다른 테스트의 근무 카드 선택자(09:00-12:00·10:00-18:00·13:00-15:00·19:00-21:00)와 겹치지 않게.
  const coachWorkerShift = (id, workerId, workerName, startTime, endTime) => db.collection("schedules").doc(id).set({
    date, clientId: "client-coachworker-e2e", clientName: "겸직담당대상자", service: "활동지원",
    workerId, workerName, startTime, endTime, hours: 1, bonusHours: 0, note: "",
    createdBy: uid, updatedBy: uid, createdAt: now, updatedAt: now,
  });
  await coachWorkerShift("schedule-coachworker-own-e2e", coachWorkerUid, "겸직코치", "06:00", "07:00");
  await coachWorkerShift("schedule-coachworker-other-e2e", "worker-e2e", "인력", "07:30", "08:30");

  // 지원인력 전용 — 대상자 문서를 직접 읽지 못한다(B5-011: 요약 `/api/clients/mine`만), 할 일은 '담당 지원인력에게도
  // 보이기'를 체크한 것만 본다(B5-013). 대상자에는 화면에 나오면 안 되는 등급·월 금액을 일부러 넣는다.
  const workerViewUid = await ensureAuthUser("workerview@center.local");
  await db.collection("users").doc(workerViewUid).set({
    loginId: "workerview", name: "열람인력", role: "worker", roles: ["worker"],
    email: "workerview@center.local", isActive: true, createdAt: now,
  });
  // 사회복지사 담당으로 두지 않는다 — '담당 대상자 전체 선택' 테스트가 사회복지사 담당 수(1명)를 센다.
  await db.collection("clients").doc("client-workerview-e2e").set({
    name: "열람담당대상자", assignedStaffIds: [uid, workerViewUid], isActive: true, createdAt: now,
    serviceLimits: { 활동지원: 80 }, 장기요양Grade: "2등급", 장기요양MonthlyAmount: 1234567,
  });
  // 시간은 다른 테스트의 근무 카드 선택자와 겹치지 않게(22:00~23:00).
  await db.collection("schedules").doc("schedule-workerview-e2e").set({
    date, clientId: "client-workerview-e2e", clientName: "열람담당대상자", service: "활동지원",
    workerId: workerViewUid, workerName: "열람인력", startTime: "22:00", endTime: "23:00", hours: 1, bonusHours: 0, note: "",
    createdBy: uid, updatedBy: uid, createdAt: now, updatedAt: now,
  });
  const workerViewTodo = (id, content, extra) => db.collection("todos").doc(id).set({
    date, clientId: "client-workerview-e2e", clientName: "열람담당대상자", content, isDone: false,
    createdBy: uid, updatedBy: uid, createdAt: now, updatedAt: now, ...extra,
  });
  await workerViewTodo("todo-workerview-visible-e2e", "지원인력 공개 할 일", { visibleToWorkers: true });
  await workerViewTodo("todo-workerview-hidden-e2e", "사회복지사 전용 메모", { visibleToWorkers: false });
  await workerViewTodo("todo-workerview-legacy-e2e", "공개 범위 없는 예전 할 일", {});

  // 사용자 문서가 **없는** 로그인 계정 — 로드 실패 뒤 재로그인 시나리오에서 테스트가 문서를 만들고 지운다.
  const reloginUid = await ensureAuthUser("relogin@center.local");
  await db.collection("users").doc(reloginUid).delete();

  console.log("[seed-e2e] admin uid =", uid, "staff uid =", staffUid);
}

main().catch((error) => {
  console.error("[seed-e2e] 실패:", error);
  process.exit(1);
});
