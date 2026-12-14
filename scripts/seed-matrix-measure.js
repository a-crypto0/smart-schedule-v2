// scripts/seed-matrix-measure.js
/* eslint-env node */
/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS 시드 스크립트 */

// 표 보기 첫 그리기 측정(설계 D7-07 · 실행 목록 E53)의 에뮬레이터 시드 — 목표 규모: 대상자 150명 · 지원인력 120명 · 이번 달 근무 ≈6,200건
// (대상자마다 날마다 오전 1건 + 사흘에 한 번 오후 1건). 근무는 판정 없이 Admin SDK로 바로 쓴다 — 겹침·한도는 그리기 시간과 무관하다.
// `npm run measure:matrix-render`가 emulators:exec 안에서 부른다(FIRESTORE_EMULATOR_HOST·FIREBASE_AUTH_EMULATOR_HOST 전제).
const { getApps, initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore } = require("firebase-admin/firestore");

const CLIENTS = 150;
const WORKERS = 120;
const BATCH = 450;

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  console.error("에뮬레이터 환경이 아닙니다. npm run measure:matrix-render로 실행하세요.");
  process.exit(1);
}

if (!getApps().length) initializeApp({ projectId: process.env.GCLOUD_PROJECT || "demo-e2e" });

const pad = (value) => String(value).padStart(2, "0");

/** 이번 달(이 PC 시간대 — 근무표가 여는 달)의 날짜 `YYYY-MM-DD` 목록. */
function currentMonthDates(today = new Date()) {
  const year = today.getFullYear();
  const month = today.getMonth() + 1;
  const days = new Date(year, month, 0).getDate();
  return Array.from({ length: days }, (_, index) => `${year}-${pad(month)}-${pad(index + 1)}`);
}

async function main() {
  const auth = getAuth();
  const db = getFirestore();
  const now = new Date().toISOString();

  let adminUid;
  try {
    adminUid = (await auth.getUserByEmail("admin@center.local")).uid;
    await auth.updateUser(adminUid, { password: "test1234", disabled: false });
  } catch {
    adminUid = (await auth.createUser({ email: "admin@center.local", password: "test1234", emailVerified: true })).uid;
  }

  const writes = [];
  writes.push([db.collection("users").doc(adminUid), {
    loginId: "admin", name: "관리자", role: "admin", roles: ["admin"], email: "admin@center.local", isActive: true, createdAt: now,
  }]);
  const workerId = (index) => `measure-worker-${index % WORKERS}`;
  for (let index = 0; index < WORKERS; index += 1) {
    writes.push([db.collection("users").doc(workerId(index)), {
      loginId: `mw${index}`, name: `측정인력${index}`, role: "worker", roles: ["worker"], isActive: true, createdAt: now,
    }]);
  }
  const dates = currentMonthDates();
  let schedules = 0;
  for (let client = 0; client < CLIENTS; client += 1) {
    const clientId = `measure-client-${client}`;
    const clientName = `측정대상자${client}`;
    const morning = workerId(client);
    const afternoon = workerId(client + WORKERS / 2);
    writes.push([db.collection("clients").doc(clientId), {
      name: clientName, assignedStaffIds: [adminUid, morning, afternoon], isActive: true, createdAt: now,
    }]);
    dates.forEach((date, day) => {
      const shifts = [{ worker: morning, service: "활동지원", startTime: "09:00", endTime: "12:00" }];
      if ((day + client) % 3 === 0) {
        shifts.push({ worker: afternoon, service: client % 2 === 0 ? "자부담" : "돌봄코치", startTime: "14:00", endTime: "17:00" });
      }
      shifts.forEach((shift, slot) => {
        schedules += 1;
        writes.push([db.collection("schedules").doc(`measure-${client}-${date}-${slot}`), {
          date, clientId, clientName, service: shift.service,
          workerId: shift.worker, workerName: `측정인력${Number(shift.worker.split("-").pop())}`,
          startTime: shift.startTime, endTime: shift.endTime, hours: 3, bonusHours: 0, note: "",
          createdBy: adminUid, updatedBy: adminUid, createdAt: now, updatedAt: now,
        }]);
      });
    });
  }

  for (let start = 0; start < writes.length; start += BATCH) {
    const batch = db.batch();
    for (const [ref, data] of writes.slice(start, start + BATCH)) batch.set(ref, data);
    await batch.commit();
  }
  console.log(`[seed-matrix-measure] 대상자 ${CLIENTS} · 지원인력 ${WORKERS} · ${dates[0].slice(0, 7)} 근무 ${schedules}건`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
