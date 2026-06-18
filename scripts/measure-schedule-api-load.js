/* eslint-env node */
/*
 * 일정 API 대량 데이터 성능/비용 사전 측정 도구.
 * 실제 쓰기를 하지 않고 Firestore 데이터를 읽어 /api/schedules 변경 시 읽기 범위를 추정한다.
 *
 * 사용:
 *   node scripts/measure-schedule-api-load.js --year=2026 --month=6
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트
const admin = require("firebase-admin");

function buildCredential() {
  const serviceAccountKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (serviceAccountKey) return admin.credential.cert(JSON.parse(serviceAccountKey));

  const projectId = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY ? process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n") : undefined;
  if (projectId && clientEmail && privateKey) {
    return admin.credential.cert({ projectId, clientEmail, privateKey });
  }

  throw new Error(
    "Firebase Admin credentials are missing. Set FIREBASE_SERVICE_ACCOUNT_KEY or FIREBASE_PROJECT_ID/FIREBASE_CLIENT_EMAIL/FIREBASE_PRIVATE_KEY.",
  );
}

function getArg(name, fallback) {
  const prefix = `--${name}=`;
  const arg = process.argv.find((value) => value.startsWith(prefix));
  return arg ? arg.slice(prefix.length) : fallback;
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

function shiftDate(date, days) {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

function percentile(values, ratio) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1);
  return sorted[index];
}

async function main() {
  const now = new Date();
  const year = Number(getArg("year", String(now.getUTCFullYear())));
  const month = Number(getArg("month", String(now.getUTCMonth() + 1)));
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error("Usage: node scripts/measure-schedule-api-load.js --year=2026 --month=6");
  }

  admin.initializeApp({
    credential: buildCredential(),
    projectId: process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  });
  const db = admin.firestore();
  const monthStart = `${year}-${pad2(month)}-01`;
  const nextMonth = month === 12 ? `${year + 1}-01-01` : `${year}-${pad2(month + 1)}-01`;
  const monthEnd = shiftDate(nextMonth, -1);
  const queryStart = shiftDate(monthStart, -1);
  const queryEnd = shiftDate(monthEnd, 1);

  const [scheduleSnap, coachSnap, annualSnap] = await Promise.all([
    db.collection("schedules").where("date", ">=", queryStart).where("date", "<=", queryEnd).get(),
    db.collection("houseCoachShifts").where("date", ">=", queryStart).where("date", "<=", queryEnd).get(),
    db.collection("schedules").where("date", ">=", `${year}-01-01`).where("date", "<=", `${year}-12-31`).get(),
  ]);

  const schedulesByDate = new Map();
  const schedulesByClientYear = new Map();
  annualSnap.forEach((docSnap) => {
    const data = docSnap.data() || {};
    const date = typeof data.date === "string" ? data.date : "unknown";
    const clientId = typeof data.clientId === "string" ? data.clientId : "unknown";
    schedulesByDate.set(date, (schedulesByDate.get(date) || 0) + 1);
    if (data.service === "돌봄코치") {
      schedulesByClientYear.set(clientId, (schedulesByClientYear.get(clientId) || 0) + 1);
    }
  });
  const dailyCounts = [...schedulesByDate.values()];
  const annualCareCoachCounts = [...schedulesByClientYear.values()];

  console.log(`측정 범위: ${monthStart}..${monthEnd} (/api/schedules 충돌조회 ${queryStart}..${queryEnd})`);
  console.log(`월±1일 schedules 읽기 후보: ${scheduleSnap.size}`);
  console.log(`월±1일 houseCoachShifts 읽기 후보: ${coachSnap.size}`);
  console.log(`연간 schedules 읽기 후보(돌봄코치 한도 계산): ${annualSnap.size}`);
  console.log(`일별 schedules p95/max: ${percentile(dailyCounts, 0.95)} / ${dailyCounts.length ? Math.max(...dailyCounts) : 0}`);
  console.log(`대상자별 연간 돌봄코치 일정 p95/max: ${percentile(annualCareCoachCounts, 0.95)} / ${annualCareCoachCounts.length ? Math.max(...annualCareCoachCounts) : 0}`);

  const estimatedWorstCaseReads = scheduleSnap.size + coachSnap.size + annualSnap.size;
  console.log(`추정 최악 읽기 수(단일 돌봄코치 변경, 문서/holiday/client/user/lock 제외): ${estimatedWorstCaseReads}`);
  if (estimatedWorstCaseReads > 5000) {
    console.warn("WARN 일정 변경 1회당 읽기 후보가 5,000건을 초과합니다. 집계 문서/좁은 복합 쿼리 설계를 검토하세요.");
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
