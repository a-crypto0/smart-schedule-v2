/* eslint-env node */
/*
 * Firestore 일일 읽기 예산 진단 도구.
 *
 * `measure-schedule-api-load.js`는 /api/schedules 저장 경로만 본다. 이 스크립트는
 * 무료 한도(50,000 읽기/일)를 실제로 태우던 **스파이크 3종**과 **역할별 기저 읽기량**을
 * 실데이터로 세어 조치 전/후를 비교한다.
 *
 *   S1  이월 요약(monthlyUsage) — 연 캐시 무효화로 13개월 재스캔
 *   S2  돌봄코치 연간 한도 검증 — 무필터 1년치 조회
 *   S3  삭제 트랜잭션의 형제 재배분 조회 — 무필터 날짜 범위
 *
 * 쓰기는 하지 않는다. 다만 **세는 것 자체가 읽기**이므로(한 번에 수만 건) 한도가 빡빡한
 * 날에는 돌리지 말고, 가능하면 하루 시작 직후에 1회만 실행한다.
 *
 * 사용:
 *   node scripts/measure-read-budget.js --year=2026 --month=8
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트
const admin = require("firebase-admin");

const FREE_TIER_DAILY_READS = 50000;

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

function monthBounds(year, month) {
  const from = `${year}-${pad2(month)}-01`;
  const nextMonth = month === 12 ? `${year + 1}-01-01` : `${year}-${pad2(month + 1)}-01`;
  return { from, to: shiftDate(nextMonth, -1) };
}

function percentile(values, ratio) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1);
  return sorted[index];
}

function maxOf(values) {
  return values.length ? Math.max(...values) : 0;
}

/** 문서를 받지 않고 개수만 센다 — 집계 쿼리는 1,000건당 1회 읽기로 과금된다. */
async function countQuery(query) {
  const snap = await query.count().get();
  return snap.data().count;
}

async function countSchedulesInRange(db, from, to) {
  return countQuery(db.collection("schedules").where("date", ">=", from).where("date", "<=", to));
}

function line(label, before, after, note) {
  const saved = before > 0 ? `${Math.round((1 - after / before) * 100)}%` : "-";
  const columns = [
    label.padEnd(34),
    String(before).padStart(9),
    String(after).padStart(9),
    saved.padStart(6),
  ].join(" ");
  return note ? `${columns}  ${note}` : columns;
}

async function measureSpikes(db, year, month) {
  const windowStart = `${year - 1}-12-01`;
  const windowEnd = `${year}-12-31`;

  // S1 — 예전에는 창 전체(13개월)를 한 번에 스캔했다. 지금은 무효화된 달만 다시 읽는다.
  const windowTotal = await countSchedulesInRange(db, windowStart, windowEnd);
  const perMonth = [];
  for (let index = 0; index < 13; index += 1) {
    const target = index === 0
      ? { year: year - 1, month: 12 }
      : { year, month: index };
    const bounds = monthBounds(target.year, target.month);
    const from = index === 0 ? windowStart : shiftDate(bounds.from, -1);
    perMonth.push(await countSchedulesInRange(db, from, bounds.to));
  }

  // S2 — 예전에는 무필터 1년치. 지금은 대상자 1명 + 돌봄코치만.
  const annualUnscoped = await countSchedulesInRange(db, `${year - 1}-12-31`, windowEnd);
  const careCoachSnap = await db.collection("schedules")
    .where("service", "==", "돌봄코치")
    .where("date", ">=", `${year - 1}-12-31`)
    .where("date", "<=", windowEnd)
    .select("clientId")
    .get();
  const careCoachByClient = new Map();
  careCoachSnap.forEach((docSnap) => {
    const clientId = docSnap.get("clientId") || "unknown";
    careCoachByClient.set(clientId, (careCoachByClient.get(clientId) || 0) + 1);
  });
  const careCoachCounts = [...careCoachByClient.values()];

  // S3 — 삭제 형제 재배분. 예전에는 무필터 날짜 범위, 지금은 근무자 축.
  const bounds = monthBounds(year, month);
  const deleteFrom = shiftDate(bounds.from, -1);
  const deleteTo = shiftDate(bounds.to, 1);
  const deleteUnscoped = await countSchedulesInRange(db, deleteFrom, deleteTo);
  const workerSnap = await db.collection("schedules")
    .where("date", ">=", deleteFrom)
    .where("date", "<=", deleteTo)
    .select("workerId")
    .get();
  const byWorker = new Map();
  workerSnap.forEach((docSnap) => {
    const workerId = docSnap.get("workerId") || "unknown";
    byWorker.set(workerId, (byWorker.get(workerId) || 0) + 1);
  });
  const workerCounts = [...byWorker.values()];

  return {
    s1: { before: windowTotal, afterWorstMonth: maxOf(perMonth), afterCacheHit: 28, perMonth },
    s2: {
      before: annualUnscoped,
      afterP95: percentile(careCoachCounts, 0.95),
      afterMax: maxOf(careCoachCounts),
      clientsWithCareCoach: careCoachCounts.length,
    },
    s3: {
      before: deleteUnscoped,
      afterP95: percentile(workerCounts, 0.95),
      afterMax: maxOf(workerCounts),
    },
  };
}

async function measureRoleBaselines(db, year, month) {
  const bounds = monthBounds(year, month);
  const from = shiftDate(bounds.from, -1);
  const to = shiftDate(bounds.to, 1);

  const [monthSchedules, monthTodos, monthCoachShifts, activeClients, allUsers, activeUsers, workerCoachUsers, adminStaffUsers, allPatterns, activePatterns] =
    await Promise.all([
      countSchedulesInRange(db, from, to),
      countQuery(db.collection("todos").where("date", ">=", from).where("date", "<=", to)),
      countQuery(db.collection("houseCoachShifts").where("date", ">=", from).where("date", "<=", to)),
      countQuery(db.collection("clients").where("isActive", "==", true)),
      countQuery(db.collection("users")),
      countQuery(db.collection("users").where("isActive", "==", true)),
      countQuery(db.collection("users").where("roles", "array-contains-any", ["worker", "coach"]).where("isActive", "==", true)),
      countQuery(db.collection("users").where("roles", "array-contains-any", ["admin", "staff"])),
      countQuery(db.collection("patterns")),
      countQuery(db.collection("patterns").where("isActive", "==", true)),
    ]);

  // staff/worker의 월 근무는 담당 대상자 수에 비례한다 — 담당 분포로 환산한다.
  const clientSnap = await db.collection("clients").where("isActive", "==", true).select("assignedStaffIds").get();
  const perStaffClients = new Map();
  clientSnap.forEach((docSnap) => {
    const assigned = docSnap.get("assignedStaffIds") || [];
    assigned.forEach((uid) => perStaffClients.set(uid, (perStaffClients.get(uid) || 0) + 1));
  });
  const assignedCounts = [...perStaffClients.values()];
  const clientShare = activeClients > 0 ? monthSchedules / activeClients : 0;

  return {
    monthSchedules,
    monthTodos,
    monthCoachShifts,
    activeClients,
    users: { all: allUsers, active: activeUsers, workerCoach: workerCoachUsers, adminStaff: adminStaffUsers },
    patterns: { all: allPatterns, active: activePatterns },
    staffAssignedClientsP95: percentile(assignedCounts, 0.95),
    estimatedStaffMonthSchedules: Math.round(clientShare * percentile(assignedCounts, 0.95)),
  };
}

async function main() {
  const now = new Date();
  const year = Number(getArg("year", String(now.getUTCFullYear())));
  const month = Number(getArg("month", String(now.getUTCMonth() + 1)));
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error("Usage: node scripts/measure-read-budget.js --year=2026 --month=8");
  }

  admin.initializeApp({
    credential: buildCredential(),
    projectId: process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  });
  const db = admin.firestore();

  const spikes = await measureSpikes(db, year, month);
  const baselines = await measureRoleBaselines(db, year, month);

  console.log(`\n무료 한도 ${FREE_TIER_DAILY_READS.toLocaleString()} 읽기/일 기준 — ${year}년 ${month}월 데이터\n`);

  console.log("── 스파이크 3종 (동작 1회당 읽기) ──────────────────────────────");
  console.log(`${"".padEnd(34)}${"조치 전".padStart(11)}${"조치 후".padStart(10)}${"절감".padStart(8)}`);
  console.log(line("S1 이월 요약(달력 진입)", spikes.s1.before, spikes.s1.afterCacheHit, "캐시 히트 시"));
  console.log(line("S1 이월 요약(1개월 무효화)", spikes.s1.before, spikes.s1.afterWorstMonth, "최악 단일 월"));
  console.log(line("S2 돌봄코치 연간 검증", spikes.s2.before, spikes.s2.afterMax, `대상자 ${spikes.s2.clientsWithCareCoach}명 중 최대`));
  console.log(line("S3 삭제 형제 재배분", spikes.s3.before, spikes.s3.afterMax, "근무자 1명 최대"));

  console.log("\n── 역할별 기저 읽기량 (달력 1회 진입) ──────────────────────────");
  const adminBase = baselines.monthSchedules + baselines.monthTodos + baselines.monthCoachShifts
    + baselines.activeClients + baselines.users.workerCoach + baselines.patterns.active;
  const staffBase = baselines.estimatedStaffMonthSchedules + baselines.monthCoachShifts
    + baselines.users.workerCoach + baselines.staffAssignedClientsP95;
  console.log(`admin·coach : 약 ${adminBase.toLocaleString()} (월 근무 ${baselines.monthSchedules} 무필터 + 할일 ${baselines.monthTodos} + 주거코치 ${baselines.monthCoachShifts} + 대상자 ${baselines.activeClients} + 인력 ${baselines.users.workerCoach} + 패턴 ${baselines.patterns.active})`);
  console.log(`staff       : 약 ${staffBase.toLocaleString()} (담당 대상자 p95 ${baselines.staffAssignedClientsP95}명 → 월 근무 약 ${baselines.estimatedStaffMonthSchedules})`);
  console.log(`worker      : 담당 대상자·본인 근무만 — 보통 수십 건`);

  console.log("\n── 집계로 대체한 구독 (설정 개요) ─────────────────────────────");
  console.log(line("users 전체 구독 → 집계 2회", baselines.users.all, 2));
  console.log(line("patterns 전체 구독 → 집계 2회", baselines.patterns.all, 2));

  const summary = { year, month, spikes, baselines, estimates: { adminBase, staffBase } };
  console.log(`\nJSON_SUMMARY ${JSON.stringify(summary)}`);

  const worstSpike = Math.max(spikes.s1.afterWorstMonth, spikes.s2.afterMax, spikes.s3.afterMax);
  if (worstSpike > FREE_TIER_DAILY_READS / 10) {
    console.warn(
      `\nWARN 조치 후에도 동작 1회가 한도의 10%(${FREE_TIER_DAILY_READS / 10})를 넘습니다 — 추가 스코프 축소나 집계 문서를 검토하세요.`,
    );
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
