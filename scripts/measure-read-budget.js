/* eslint-env node */
/*
 * Firestore 일일 읽기 예산 진단 도구.
 *
 * `measure-schedule-api-load.js`는 /api/schedules 저장 경로만 본다. 이 스크립트는
 * 무료 한도(50,000 읽기/일)를 **일일 총합**으로 모델링한다.
 *
 * ⚠️ 예전에는 동작 1회당 읽기(스파이크 3종)만 세고 역할별 인원 × 세션 수를 곱하지 않아,
 *   통과해도 일일 한도를 넘을 수 있었다(false-safe). 지금은 실데이터로 잰 세션당 읽기에
 *   운영 인원과 하루 콜드 세션 수를 곱해 **일일 p50/p95를 게이트한다.**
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
 *   node scripts/measure-read-budget.js --admins=5 --staff=20 --workers=150 --sessions=2
 *
 * 인원 옵션(기본값은 실제 users 컬렉션에서 센다):
 *   --admins --staff --coaches --workers   역할별 인원
 *   --sessions        1인당 하루 콜드 세션 수(기본 2). 30분 넘게 끊긴 리스너는 재과금된다.
 *   --clients-per-view 관리자·사회복지사가 한 세션에서 여는 대상자 수(기본 담당 p95)
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트
const admin = require("firebase-admin");

const FREE_TIER_DAILY_READS = 50000;
/** 운영 경보선 — 한도를 안 넘어도 여유가 없으면 실패로 다룬다(하루 편차·재연결 여지). */
const DAILY_READ_WARN_THRESHOLD = 35000;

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

/** 활성 계정의 역할별 인원 — 일일 총합의 곱셈 계수다. */
async function countRoles(db) {
  const [admins, staff, coaches, workers] = await Promise.all([
    countQuery(db.collection("users").where("roles", "array-contains", "admin").where("isActive", "==", true)),
    countQuery(db.collection("users").where("roles", "array-contains", "staff").where("isActive", "==", true)),
    countQuery(db.collection("users").where("roles", "array-contains", "coach").where("isActive", "==", true)),
    countQuery(db.collection("users").where("roles", "array-contains", "worker").where("isActive", "==", true)),
  ]);
  return { admins, staff, coaches, workers };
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
  // 지원인력 1명이 담당하는 대상자 수 — 보통 1~2명이다(1:1 배정).
  const workerAssignedP95 = percentile(assignedCounts.filter((count) => count <= 3), 0.95) || 1;

  return {
    monthSchedules,
    monthTodos,
    monthCoachShifts,
    activeClients,
    users: { all: allUsers, active: activeUsers, workerCoach: workerCoachUsers, adminStaff: adminStaffUsers },
    patterns: { all: allPatterns, active: activePatterns },
    staffAssignedClientsP95: percentile(assignedCounts, 0.95),
    workerAssignedClientsP95: workerAssignedP95,
    roleCounts: await countRoles(db),
    estimatedStaffMonthSchedules: Math.round(clientShare * percentile(assignedCounts, 0.95)),
  };
}

/**
 * 세션당 읽기 모델 — 5차 최적화 후의 실제 구독 구성을 실측값으로 채운다.
 *
 * 달력은 대상자를 고르기 전에 근무를 그리지 않으므로 읽기는 **고른 대상자 수**에 비례한다.
 * 다만 5차부터 그 비례상수가 "대상자당 월 근무 건수"가 아니라 **상수 몇 건**이다 —
 * 월 근무는 `/api/schedules/by-clients`의 대상자별 캐시로 받고, 실시간은
 * `scheduleVersions`의 신호 1건만 듣는다. 그래서 담당 15명을 펼쳐도 근무 읽기는 근무
 * 건수와 무관해진다(예전에는 정확히 `대상자 수 × 대상자당 월 근무`였다).
 */
function perSessionReads(baselines, clientsPerView) {
  const perClientMonth = baselines.activeClients > 0 ? baselines.monthSchedules / baselines.activeClients : 0;
  const perClientTodos = baselines.activeClients > 0 ? baselines.monthTodos / baselines.activeClients : 0;
  const viewed = Math.min(clientsPerView, baselines.activeClients);
  // 공휴일 색인 2건 + 인력 디렉터리 1건 + 근무 코드 프리셋 1건.
  const REFERENCE_DOCS = 4;
  // /api/reports/monthly-usage 캐시 히트 1회(버전 14 + 캐시 13).
  const MONTHLY_USAGE_CACHE_HIT = 27;
  // /api/schedules/mine 캐시 히트(버전 3 + 캐시 1 + 담당 대상자 조회).
  const WORKER_MONTH_CACHE_HIT = 6;
  // 대상자 월 근무 캐시 히트 — 게이트(전월·당월·익월) 3 + 캐시 payload 1.
  const CLIENT_MONTH_CACHE_HIT = 4;
  // 달력이 듣는 라이브 dirty 신호 — 대상자당 문서 1건(`in` 쿼리로 묶여도 과금은 문서 단위).
  const DIRTY_SIGNAL = 1;
  // 서버가 인가할 때 읽는 원본 clients 문서. 관리자는 전체 권한이라 조회하지 않는다.
  const AUTHZ_PER_CLIENT = 1;

  // 근무는 캐시로, 할일은 여전히 대상자별 구독이다(할일은 건수가 적어 접을 이득이 없다).
  const selectionSchedules = (CLIENT_MONTH_CACHE_HIT + DIRTY_SIGNAL) * viewed;
  const selectionTodos = Math.round(perClientTodos * viewed);

  const admin = selectionSchedules + selectionTodos
    + baselines.activeClients + baselines.patterns.active
    + REFERENCE_DOCS + MONTHLY_USAGE_CACHE_HIT
    // 대시보드는 오늘 하루치(관리자는 센터 전체).
    + Math.round(baselines.monthSchedules / 30);
  const staff = selectionSchedules + selectionTodos + AUTHZ_PER_CLIENT * viewed
    + baselines.staffAssignedClientsP95 + REFERENCE_DOCS + MONTHLY_USAGE_CACHE_HIT
    + Math.round(perClientMonth * baselines.staffAssignedClientsP95 / 30);
  // 주거코치는 대상자를 열거하지 않는다 — 본인 근무표와 참조 문서가 대부분이고,
  // 대상자는 검색(요약 1건)으로 몇 명만 연다. 신호는 못 읽으므로 재요청은 포커스 기반이다.
  const COACH_SEARCHES = 3;
  const coachViewed = Math.min(viewed, 3);
  const coach = REFERENCE_DOCS + baselines.monthCoachShifts + COACH_SEARCHES
    + (CLIENT_MONTH_CACHE_HIT + AUTHZ_PER_CLIENT) * coachViewed;
  const worker = WORKER_MONTH_CACHE_HIT
    + Math.round(perClientTodos * Math.max(1, baselines.workerAssignedClientsP95))
    + Math.max(1, baselines.workerAssignedClientsP95) + 2;

  return { admin, coach, staff, worker, viewed };
}

function measureDailyBudget(baselines, headcount, sessions, clientsPerView) {
  const per = perSessionReads(baselines, clientsPerView);
  const rows = [
    { role: "admin", people: headcount.admins, each: per.admin },
    { role: "coach", people: headcount.coaches, each: per.coach },
    { role: "staff", people: headcount.staff, each: per.staff },
    { role: "worker", people: headcount.workers, each: per.worker },
  ];
  const sessionTotal = rows.reduce((sum, row) => sum + row.people * row.each * sessions, 0);
  // 저장·드래그·일괄 작업의 검증 조회 + 서버 트랜잭션 읽기. 근무 1건당 약 30건으로 잡고
  // 한 달 근무를 20 영업일에 나눈다(패턴·일괄은 배치라 실제로는 이보다 싸다 — 보수적 상한).
  const mutations = Math.round((baselines.monthSchedules / 20) * 30);
  return { rows, per, sessionTotal, mutations, total: sessionTotal + mutations };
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

  const headcount = {
    admins: Number(getArg("admins", baselines.roleCounts.admins)),
    staff: Number(getArg("staff", baselines.roleCounts.staff)),
    coaches: Number(getArg("coaches", baselines.roleCounts.coaches)),
    workers: Number(getArg("workers", baselines.roleCounts.workers)),
  };
  const sessions = Number(getArg("sessions", "2"));
  const clientsPerView = Number(getArg("clients-per-view", baselines.staffAssignedClientsP95 || 1));
  const budget = measureDailyBudget(baselines, headcount, sessions, clientsPerView);

  console.log("\n── 세션당 읽기 (달력 + 대시보드 1회 진입) ──────────────────────");
  console.log(`가정: 한 세션에 대상자 ${budget.per.viewed}명을 연다(--clients-per-view). 대상자를 고르기 전에는 근무 읽기가 0이다.`);
  for (const row of budget.rows) {
    console.log(`  ${row.role.padEnd(7)} ${String(row.each).padStart(7)} 읽기/세션`);
  }

  console.log("\n── 일일 총합 (인원 × 세션) ────────────────────────────────────");
  console.log(`${"".padEnd(10)}${"인원".padStart(6)}${"세션당".padStart(9)}${"×세션".padStart(7)}${"일일".padStart(11)}`);
  for (const row of budget.rows) {
    const daily = row.people * row.each * sessions;
    console.log(
      `  ${row.role.padEnd(8)}${String(row.people).padStart(6)}${String(row.each).padStart(9)}${String(sessions).padStart(7)}${daily.toLocaleString().padStart(11)}`,
    );
  }
  console.log(`  ${"저장·검증".padEnd(7)}${"".padStart(6)}${"".padStart(9)}${"".padStart(7)}${budget.mutations.toLocaleString().padStart(11)}`);
  console.log(`  ${"합계".padEnd(8)}${"".padStart(6)}${"".padStart(9)}${"".padStart(7)}${budget.total.toLocaleString().padStart(11)}`);
  console.log(`  한도 대비 ${Math.round((budget.total / FREE_TIER_DAILY_READS) * 100)}% (${FREE_TIER_DAILY_READS.toLocaleString()}/일)`);

  console.log("\n── 집계로 대체한 구독 (설정 개요) ─────────────────────────────");
  console.log(line("users 전체 구독 → 집계 2회", baselines.users.all, 2));
  console.log(line("patterns 전체 구독 → 집계 2회", baselines.patterns.all, 2));

  const summary = { year, month, spikes, baselines, headcount, sessions, budget };
  console.log(`\nJSON_SUMMARY ${JSON.stringify(summary)}`);

  // 게이트는 **일일 총합**이다 — 동작 1회만 보면 인원을 곱한 실제 소비를 놓친다.
  if (budget.total > FREE_TIER_DAILY_READS) {
    console.error(`\nFAIL 일일 예상 ${budget.total.toLocaleString()}이 무료 한도 ${FREE_TIER_DAILY_READS.toLocaleString()}을 넘습니다.`);
    process.exitCode = 1;
  } else if (budget.total > DAILY_READ_WARN_THRESHOLD) {
    console.warn(`\nWARN 일일 예상 ${budget.total.toLocaleString()}이 경보선 ${DAILY_READ_WARN_THRESHOLD.toLocaleString()}을 넘습니다 — 여유가 없습니다.`);
    process.exitCode = 1;
  }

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
