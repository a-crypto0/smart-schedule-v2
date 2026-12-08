// scripts/measure-schedule-api-load.js
/* eslint-env node */
/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트 */
/*
 * 근무 저장(/api/schedules) 1건의 읽기 사전 측정 — 쓰기 없이 **count() 집계**와 표본 저장마다 근무 1건 조회(필드 3개)로 센다.
 *
 * 저장 경로가 실제로 읽는 축(같은 근무자·같은 대상자의 [D−2, D+2] 창, `in` 청크, 겸직 코치 근무,
 * 돌봄코치 연간)을 그대로 재고, **실제 근무 1건을 저장할 때**의 읽기로 P95·최대를 낸다.
 * 모델과 기준값은 scripts/schedule-api-load-core.js에 있다.
 * 하루 전체 읽기는 이 스크립트가 아니라 `measure:read-budget`이 본다.
 *
 * 순서:
 *  1. directories/workers·directories/clients(2읽기)에서 활성 지원인력·대상자 id를 얻는다.
 *  2. id마다 그 달 저장 창 범위의 근무 수를 센다(id당 1읽기) — 분포와 표본 선택용.
 *  3. 대상자마다 연간 돌봄코치 수를 센다(대상자당 1읽기) — 저장 경로와 같은 인덱스를 쓴다.
 *  4. 근무가 가장 많은 `--sample`명(기본 20)씩, 5일 표본 구간마다 그 구간의 첫 근무 1건을 읽어(근무자·대상자·날짜만)
 *     그 근무를 저장할 때의 근무자 축·대상자 축 창을 함께 센다.
 * 측정 자체의 읽기는 시작할 때 예상 상한을 출력한다(인력 150·대상자 130·겸직 4·표본 20이면 ≈1,400).
 * 그 합이 `measurement-guard.js`의 상한(2,500 — 무료 한도의 5%)을 넘으면 `--yes` 없이는 표본을 세지 않고 멈춘다(A7-014).
 *
 * 사용:
 *   node scripts/measure-schedule-api-load.js --year=2026 --month=6 [--sample=20] [--yes]
 */

const admin = require("firebase-admin");
const core = require("./schedule-api-load-core.js");
const { evaluateMeasurementReads, formatMeasurementPlan, measurementConfirmationError } = require("./measurement-guard.js");
const { announceFirebaseTarget } = require("./lib/firebaseTarget.js");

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

/** 동시에 수백 건의 count()를 띄우지 않도록 묶어서 돈다. */
async function mapLimit(items, limit, task) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await task(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** 파생 요약 문서의 항목 — 없으면 앱이 자가 치유하기 전이므로 멈춘다(원본 전체를 읽지 않는다). */
async function readDirectoryEntries(db, id) {
  const snap = await db.collection("directories").doc(id).get();
  const data = snap.data();
  if (!data || !data.entries || typeof data.entries !== "object") {
    throw new Error(`directories/${id} 문서가 없습니다. 앱에 한 번 접속해 요약이 만들어진 뒤 다시 실행하세요.`);
  }
  if (data.complete !== true) {
    console.warn(`WARN directories/${id}가 원본 전체에서 만들어진 표시(complete)가 없습니다 — 일부 id가 빠졌을 수 있습니다.`);
  }
  return data.entries;
}

async function main() {
  const now = new Date();
  const year = Number(getArg("year", String(now.getUTCFullYear())));
  const month = Number(getArg("month", String(now.getUTCMonth() + 1)));
  const sampleSize = Number(getArg("sample", String(core.DEFAULT_SAMPLE_SIZE)));
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12
    || !Number.isInteger(sampleSize) || sampleSize < 1 || sampleSize > 200) {
    throw new Error("Usage: node scripts/measure-schedule-api-load.js --year=2026 --month=6 [--sample=20] [--yes]");
  }

  announceFirebaseTarget();
  admin.initializeApp({
    credential: buildCredential(),
    projectId: process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  });
  const db = admin.firestore();
  const count = async (query) => (await query.count().get()).data().count;
  const schedules = db.collection("schedules");
  const coachShifts = db.collection("houseCoachShifts");

  const workerEntries = await readDirectoryEntries(db, "workers");
  const clientEntries = await readDirectoryEntries(db, "clients");
  const rolesOf = (entry) => (Array.isArray(entry && entry.roles) ? entry.roles : []);
  const workerIds = Object.keys(workerEntries).filter((id) => rolesOf(workerEntries[id]).includes("worker"));
  const dualRoleIds = new Set(workerIds.filter((id) => rolesOf(workerEntries[id]).includes("coach")));
  const clientIds = Object.keys(clientEntries);

  const scope = core.saveScopeRange(year, month);
  const sampleDates = core.sampleSaveDates(year, month);
  const sampleBlocks = core.sampleSaveBlocks(year, month);
  const annualRange = core.careCoachAnnualRange(year);
  console.log(`측정: ${year}-${month} 근무 저장 1건 (창 ±${core.SAVE_PATH_DATE_PADDING}일, 표본 구간 시작 ${sampleDates.join(", ")})`);
  console.log(`대상: 지원인력 ${workerIds.length}명(겸직 코치 ${dualRoleIds.size}) · 대상자 ${clientIds.length}명 · 표본 축마다 ${sampleSize}`);
  // 읽기 가드(A7-014) — 표본 조회를 시작하기 **전에** 이 측정의 읽기를 보여주고, 상한을 넘으면 `--yes`를 요구한다.
  // count()와 표본마다 근무 1건(필드 3개)뿐이라 평소 규모(≈1,400)는 확인 없이 돈다 — release:verify가 `--yes` 없이 부른다.
  const guardSteps = [
    { label: "디렉터리 요약 2건(이미 읽음)", reads: 2 },
    {
      label: "count() 집계 + 표본 저장마다 근무 1건",
      reads: core.estimateMeasurementReads({
        workerCount: workerIds.length,
        clientCount: clientIds.length,
        dualRoleCount: dualRoleIds.size,
        sampleSize,
        sampleDateCount: sampleDates.length,
      }) - 2,
    },
  ];
  const guard = evaluateMeasurementReads({ steps: guardSteps });
  formatMeasurementPlan(guardSteps, guard).forEach((text) => console.log(text));
  if (!guard.proceed) throw measurementConfirmationError(guard);

  // 2·3단계 — 모집단 분포와 표본 선택. 인덱스는 저장 경로와 같은 (workerId|clientId, date)·(clientId, service, date)다.
  const inScope = (query) => query.where("date", ">=", scope.start).where("date", "<=", scope.end);
  const workerMonthList = await mapLimit(workerIds, 20, (id) => count(inScope(schedules.where("workerId", "==", id))));
  const clientMonthList = await mapLimit(clientIds, 20, (id) => count(inScope(schedules.where("clientId", "==", id))));
  const careCoachAnnualCounts = await mapLimit(clientIds, 20, (id) => count(schedules
    .where("clientId", "==", id)
    .where("service", "==", core.CARE_COACH_SERVICE)
    .where("date", ">=", annualRange.start)
    .where("date", "<=", annualRange.end)));
  const workerMonthCounts = Object.fromEntries(workerIds.map((id, index) => [id, workerMonthList[index]]));
  const clientMonthCounts = Object.fromEntries(clientIds.map((id, index) => [id, clientMonthList[index]]));

  // 4단계 — 가장 바쁜 표본의 실제 저장 1건씩. 구간의 첫 근무(근무자·대상자·날짜)를 저장한다고 보고 두 축을 함께 센다.
  // 축마다 따로 표본을 세어 P95를 더하면 실제로 없는 저장이 된다(기관 서비스 근무자 + 24시간 대상자 — core 머리말).
  // 같은 축·같은 날짜는 한 번만 센다(대상자 표본의 짝 근무자가 근무자 표본과 겹칠 수 있다).
  const counted = new Map();
  const countOnce = (key, query) => {
    if (!counted.has(key)) counted.set(key, count(query));
    return counted.get(key);
  };
  const inWindow = (query, date) => {
    const range = core.saveWindow(date);
    return query.where("date", ">=", range.start).where("date", "<=", range.end);
  };
  // 저장할 근무 찾기 — (workerId|clientId, date) 인덱스, 문서 1건(0건이어도 1읽기), 필드 3개만.
  const findSave = async (field, id, block) => {
    const snap = await schedules
      .where(field, "==", id)
      .where("date", ">=", block.start)
      .where("date", "<=", block.end)
      .orderBy("date")
      .limit(1)
      .select("workerId", "clientId", "date")
      .get();
    return snap.empty ? null : snap.docs[0].data();
  };
  const measureSave = async ({ workerId, clientId, date }) => {
    const clientSchedules = await countOnce(`client:${clientId}:${date}`, inWindow(schedules.where("clientId", "==", clientId), date));
    // 공석이면 저장 경로가 근무자·코치 쿼리를 내지 않는다.
    if (!workerId || core.isVacantWorkerId(workerId)) return { worker: null, clientSchedules };
    const workerSchedules = await countOnce(`worker:${workerId}:${date}`, inWindow(schedules.where("workerId", "==", workerId), date));
    const coachShiftCount = dualRoleIds.has(workerId)
      ? await countOnce(`coach:${workerId}:${date}`, inWindow(coachShifts.where("coachId", "==", workerId), date))
      : 0;
    return { worker: { schedules: workerSchedules, coachShifts: coachShiftCount }, clientSchedules };
  };
  const sampleTargets = [
    ...core.pickBusiest(workerMonthCounts, sampleSize).map((id) => ({ field: "workerId", id })),
    ...core.pickBusiest(clientMonthCounts, sampleSize).map((id) => ({ field: "clientId", id })),
  ].flatMap((target) => sampleBlocks.map((block) => ({ ...target, block })));
  const saves = (await mapLimit(sampleTargets, 20, async ({ field, id, block }) => {
    const save = await findSave(field, id, block);
    return save && save.clientId ? measureSave(save) : null;
  })).filter(Boolean);

  const summary = core.buildScheduleApiLoadSummary({
    year,
    month,
    sampleSize,
    sampleDates,
    population: { workerMonthCounts, clientMonthCounts },
    saves,
    careCoachAnnualCounts,
  });

  const { population, windows, estimates, thresholds } = summary;
  console.log(`그 달 저장 창 범위 ${scope.start}..${scope.end}의 근무 수 p95/최대 — 지원인력 ${population.workers.p95}/${population.workers.max}, 대상자 ${population.clients.p95}/${population.clients.max}`);
  console.log(`근무자 축 읽기(근무+겸직 코치) p95/최대: ${windows.workerSide.p95} / ${windows.workerSide.max} (공석 아닌 표본 ${windows.workerSide.samples}) — 진단용`);
  console.log(`대상자 축 읽기 p95/최대: ${windows.clientSide.p95} / ${windows.clientSide.max} (표본 ${windows.clientSide.samples}) — 진단용`);
  console.log(`대상자별 연간 돌봄코치 p95/최대: ${windows.careCoachAnnual.p95} / ${windows.careCoachAnnual.max} (돌봄코치 대상자 ${windows.careCoachAnnual.samples})`);
  console.log(`단건 저장 p95/최대(돌봄코치 연간 제외, 저장 ${estimates.general.samples}건): ${estimates.general.p95} / ${estimates.general.max} — p95 기준 ${thresholds.singleSaveP95}`);
  if (estimates.careCoachMax !== null) {
    console.log(`단건 저장 상한(돌봄코치 — 가장 두꺼운 저장 + 연간 최대): ${estimates.careCoachMax}`);
  }
  console.log(`단건 저장 최악: ${estimates.worstSingleSave} — 기준 ${thresholds.singleSaveMax}(일일 무료 한도의 1%)`);
  console.log(`JSON_SUMMARY ${JSON.stringify(summary)}`);

  if (!summary.pass.singleSaveP95 || !summary.pass.singleSaveMax) {
    console.warn("WARN 근무 저장 1건의 읽기 추정이 기준을 넘습니다. 저장 경로의 조회 범위(창·축)가 넓어졌는지, 데이터가 비정상으로 몰렸는지 보세요.");
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
