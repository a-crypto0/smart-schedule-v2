/* eslint-env node */
/*
 * 일정 API 대량 데이터 성능/비용 사전 측정 도구.
 * 실제 쓰기를 하지 않고 Firestore 데이터를 **세어**(count 집계) /api/schedules 변경 시 읽기 범위를 추정한다.
 * 이 스크립트 자신의 읽기: count() 수십 회 + 올해 돌봄코치 문서 수(clientId만) — 수백~수천 건.
 *
 * 사용:
 *   node scripts/measure-schedule-api-load.js --year=2026 --month=6
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트
const admin = require("firebase-admin");

const SINGLE_MUTATION_READ_LIMIT = 1000;
const REPRESENTATIVE_DAILY_READ_LIMIT = 35000;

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

  // ⚠️ 문서를 받지 않고 **세기만** 한다. 예전에는 올해 근무 전체를 받아(10월이면 ≈57,000건)
  // 이 스크립트 1회만으로 무료 한도(50,000/일)를 넘겼다. count()는 인덱스 항목 1,000개당 1회다.
  const count = async (query) => (await query.count().get()).data().count;
  const [monthSchedules, monthCoachShifts, annualSchedules] = await Promise.all([
    count(db.collection("schedules").where("date", ">=", queryStart).where("date", "<=", queryEnd)),
    count(db.collection("houseCoachShifts").where("date", ">=", queryStart).where("date", "<=", queryEnd)),
    count(db.collection("schedules").where("date", ">=", `${year}-01-01`).where("date", "<=", `${year}-12-31`)),
  ]);

  // 일별 분포 — 대상 월의 날짜마다 count() 1회(≈31회 읽기).
  const days = [];
  for (let date = monthStart; date <= monthEnd; date = shiftDate(date, 1)) days.push(date);
  const dailyCounts = await Promise.all(days.map((date) => count(db.collection("schedules").where("date", "==", date))));

  // 대상자별 연간 돌봄코치 — 돌봄코치 문서만, clientId 필드만 받는다(올해 근무 전체가 아니다).
  const careCoachYear = await db.collection("schedules")
    .where("service", "==", "돌봄코치")
    .where("date", ">=", `${year}-01-01`)
    .where("date", "<=", `${year}-12-31`)
    .select("clientId")
    .get()
    .catch(async () => {
      // 인덱스 schedules (service, date)가 아직 없으면 돌봄코치 전체(연도 무관)를 받아 걸러낸다.
      const all = await db.collection("schedules").where("service", "==", "돌봄코치").select("clientId", "date").get();
      return { docs: all.docs.filter((doc) => String(doc.get("date") || "").startsWith(`${year}-`)), size: 0 };
    });
  const schedulesByClientYear = new Map();
  careCoachYear.docs.forEach((docSnap) => {
    const clientId = typeof docSnap.get("clientId") === "string" ? docSnap.get("clientId") : "unknown";
    schedulesByClientYear.set(clientId, (schedulesByClientYear.get(clientId) || 0) + 1);
  });
  const annualCareCoachCounts = [...schedulesByClientYear.values()];
  const scopedAnnualP95 = percentile(annualCareCoachCounts, 0.95);
  const scopedAnnualMax = annualCareCoachCounts.length ? Math.max(...annualCareCoachCounts) : 0;
  const scheduleSnap = { size: monthSchedules };
  const coachSnap = { size: monthCoachShifts };
  const annualSnap = { size: annualSchedules };
  const estimatedWorstCaseReads = scheduleSnap.size + coachSnap.size + scopedAnnualMax;
  const estimatedRepresentativeDailyReads = scheduleSnap.size + coachSnap.size + scopedAnnualP95;
  const summary = {
    year,
    month,
    range: { monthStart, monthEnd, queryStart, queryEnd },
    thresholds: {
      singleMutationReads: SINGLE_MUTATION_READ_LIMIT,
      representativeDailyReads: REPRESENTATIVE_DAILY_READ_LIMIT,
    },
    candidates: {
      monthSchedules: scheduleSnap.size,
      monthHouseCoachShifts: coachSnap.size,
      legacyAnnualSchedules: annualSnap.size,
      scopedAnnualCareCoachP95: scopedAnnualP95,
      scopedAnnualCareCoachMax: scopedAnnualMax,
    },
    estimates: {
      singleCareCoachMutationReads: estimatedWorstCaseReads,
      representativeDailyReads: estimatedRepresentativeDailyReads,
    },
    pass: {
      singleMutation: estimatedWorstCaseReads <= SINGLE_MUTATION_READ_LIMIT,
      representativeDaily: estimatedRepresentativeDailyReads <= REPRESENTATIVE_DAILY_READ_LIMIT,
    },
  };

  console.log(`측정 범위: ${monthStart}..${monthEnd} (/api/schedules 충돌조회 ${queryStart}..${queryEnd})`);
  console.log(`월±1일 schedules 읽기 후보: ${scheduleSnap.size}`);
  console.log(`월±1일 houseCoachShifts 읽기 후보: ${coachSnap.size}`);
  console.log(`기존 연간 schedules 읽기 후보(비교용): ${annualSnap.size}`);
  console.log(`대상 월 일별 schedules p95/max: ${percentile(dailyCounts, 0.95)} / ${dailyCounts.length ? Math.max(...dailyCounts) : 0}`);
  console.log(`대상자별 연간 돌봄코치 일정 p95/max: ${scopedAnnualP95} / ${scopedAnnualMax}`);
  console.log(`추정 최악 읽기 수(단일 돌봄코치 변경): ${estimatedWorstCaseReads} / 기준 ${SINGLE_MUTATION_READ_LIMIT}`);
  console.log(`대표 일 읽기 환산 후보: ${estimatedRepresentativeDailyReads} / 기준 ${REPRESENTATIVE_DAILY_READ_LIMIT}`);
  console.log(`JSON_SUMMARY ${JSON.stringify(summary)}`);

  if (!summary.pass.singleMutation || !summary.pass.representativeDaily) {
    console.warn("WARN 일정 API 읽기 후보가 운영 승인 기준을 초과합니다. 집계 문서나 더 좁은 쿼리 설계를 검토하세요.");
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
