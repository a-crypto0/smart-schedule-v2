/* eslint-env node */
/*
 * 활동지원·자부담 가산 일 4h 캡 "합산 적용" 백필 마이그레이션
 *
 * 기존에는 가산 일 4h 캡이 근무 1건 단위로만 적용되어, 한 근무자가 같은 날
 * 활동지원과 자부담을 함께 근무하면 가산이 각각 최대 4시간씩 인정될 수 있었다.
 * 새 규칙은 "같은 근무자 + 같은 날짜(근무 시작일)"의 활동지원+자부담 가산을 합산해
 * 일 4시간까지만 인정한다(활동지원 우선, 자부담은 잔여 한도만). 근무자가 다르면
 * 각자 별도 4h. 이 스크립트는 기존 schedules 문서의 bonusHours를 새 규칙대로 맞춘다.
 * (src/utils/workCalculation.ts의 allocateTypeADayBonusMinutes와 동일 로직)
 *
 * 자격증명은 서버 API와 동일한 환경변수를 사용한다:
 *   FIREBASE_SERVICE_ACCOUNT_KEY  (JSON 문자열)  또는
 *   FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY
 *
 * 사용:
 *   node scripts/migrate-type-a-bonus-cap.js --dry-run   # 변경 없이 미리보기
 *   node scripts/migrate-type-a-bonus-cap.js             # 실제 변환 수행
 *
 * 새 코드 배포 이후에도 미실행 상태의 기존 문서는 다음 수정/삭제 시점에 서버가
 * 자동으로 재배분하지만, 요약 화면(SummaryPanel 등)의 저장값 표시를 즉시 맞추려면
 * 배포와 함께 실행할 것. (자부담 명세서는 저장값이 아닌 실시간 재계산이라 즉시 정확함)
 *
 * ⚠️ 사용 중지(SUPERSEDED)
 * 이 스크립트의 계산은 야간+휴일 가산을 합산하던 구버전 규칙이라 현재 규칙과 맞지 않고,
 * splitBonusAtMidnight(자정 분할)도 다루지 않는다. 그대로 실행하면 모든 활동지원·자부담
 * 문서의 bonusHours가 옛 공식으로 덮어써진다.
 * 대체: scripts/migrate-recalc-surcharge-break.js
 * 그래도 실행해야 하면 ALLOW_SUPERSEDED_MIGRATION=1을 붙인다.
 */

if (!process.env.ALLOW_SUPERSEDED_MIGRATION) {
  console.error(
    "[migrate-type-a-bonus-cap] 이 스크립트는 사용 중지됐습니다.\n" +
    "  구버전 가산 공식(야간+휴일 합산)이라 현재 규칙과 맞지 않고 자정 분할도 처리하지 않습니다.\n" +
    "  대신 scripts/migrate-recalc-surcharge-break.js를 사용하세요.\n" +
    "  그래도 실행하려면 ALLOW_SUPERSEDED_MIGRATION=1을 지정하세요.",
  );
  process.exit(1);
}

// eslint-disable-next-line @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트
const admin = require("firebase-admin");

const TYPE_A_SERVICES = ["활동지원", "자부담"];
const DAILY_BONUS_CAP_MINUTES = 4 * 60;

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

// ⚠️ 아래 블록은 src/domain/schedule/timeMath.ts + workCalculation.ts의 **미러**다.
// 이 스크립트는 CommonJS라 TS 모듈을 직접 import할 수 없어 복제가 불가피하다.
// 원본(특히 자정 분할·야간대·휴게 공제)을 고치면 여기도 함께 고쳐야 한다.
// 후속 과제: tsx 러너를 도입해 미러를 없앤다(docs/modularization-plan-2026-08-09.md 부록 C).

function toMin(time) {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

function nextDayStr(date) {
  const [y, mo, d] = date.split("-").map(Number);
  const dt = new Date(y, mo - 1, d + 1);
  return [dt.getFullYear(), String(dt.getMonth() + 1).padStart(2, "0"), String(dt.getDate()).padStart(2, "0")].join("-");
}

function isSundayDate(date) {
  const [y, mo, d] = date.split("-").map(Number);
  return new Date(y, mo - 1, d).getDay() === 0;
}

function overlap(a, b, c, d) {
  return Math.max(0, Math.min(b, d) - Math.max(a, c));
}

function splitAtMidnight(schedule) {
  const startMin = toMin(schedule.startTime);
  const endMin = toMin(schedule.endTime);
  if (!schedule.isOvernightEnd) {
    return [{ date: schedule.date, startMin, endMin, rawMin: Math.max(0, endMin - startMin) }];
  }
  const segs = [];
  if (1440 - startMin > 0) segs.push({ date: schedule.date, startMin, endMin: 1440, rawMin: 1440 - startMin });
  if (endMin > 0) segs.push({ date: nextDayStr(schedule.date), startMin: 0, endMin, rawMin: endMin });
  return segs;
}

/** 캡 적용 전 가산 분 (야간 0.5x + 공휴일/일요일 0.5x) — TYPE_A 전용 */
function calcUncappedBonusMinutes(schedule, holidaySet) {
  return splitAtMidnight(schedule).reduce((sum, seg) => {
    const nightMin = overlap(seg.startMin, seg.endMin, 1320, 1440) + overlap(seg.startMin, seg.endMin, 0, 360);
    let bonus = nightMin * 0.5;
    if (holidaySet.has(seg.date) || isSundayDate(seg.date)) bonus += seg.rawMin * 0.5;
    return sum + bonus;
  }, 0);
}

/** 같은 근무자·같은 날짜(시작일) 그룹에 가산 일 4h 캡을 활동지원 우선으로 배분 */
function allocateGroup(group, holidaySet) {
  group.sort((a, b) => {
    const pa = a.service === "자부담" ? 1 : 0;
    const pb = b.service === "자부담" ? 1 : 0;
    if (pa !== pb) return pa - pb;
    const byStart = a.startTime.localeCompare(b.startTime);
    if (byStart !== 0) return byStart;
    return a.id.localeCompare(b.id);
  });
  let remaining = DAILY_BONUS_CAP_MINUTES;
  const allocated = new Map();
  for (const schedule of group) {
    const minutes = Math.min(calcUncappedBonusMinutes(schedule, holidaySet), remaining);
    allocated.set(schedule.id, minutes);
    remaining -= minutes;
  }
  return allocated;
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");

  admin.initializeApp({
    credential: buildCredential(),
    projectId: process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  });
  const db = admin.firestore();
  const writer = db.bulkWriter();

  const [scheduleSnap, holidaySnap] = await Promise.all([
    db.collection("schedules").where("service", "in", TYPE_A_SERVICES).get(),
    db.collection("holidays").get(),
  ]);
  const holidaySet = new Set(holidaySnap.docs.map((doc) => doc.id));

  const groups = new Map();
  scheduleSnap.forEach((docSnap) => {
    const data = docSnap.data() || {};
    const schedule = {
      id: docSnap.id,
      ref: docSnap.ref,
      workerId: data.workerId,
      date: data.date,
      startTime: data.startTime,
      endTime: data.endTime,
      isOvernightEnd: data.isOvernightEnd === true,
      service: data.service,
      bonusHours: typeof data.bonusHours === "number" ? data.bonusHours : 0,
    };
    const key = `${schedule.workerId}|${schedule.date}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(schedule);
  });

  const now = new Date().toISOString();
  const affectedMonths = new Set();
  let updated = 0;
  for (const group of groups.values()) {
    const allocation = allocateGroup(group, holidaySet);
    for (const schedule of group) {
      const bonusHours = (allocation.get(schedule.id) || 0) / 60;
      if (Math.abs(schedule.bonusHours - bonusHours) <= 1e-9) continue;
      updated += 1;
      affectedMonths.add(schedule.date.slice(0, 7)); // "YYYY-MM"
      console.log(
        `  [${dryRun ? "dry-run" : "update"}] schedules/${schedule.id} (${schedule.date} ${schedule.service}): ` +
        `bonusHours ${schedule.bonusHours} → ${bonusHours > 0 ? bonusHours : "(삭제)"}`,
      );
      if (!dryRun) {
        writer.update(schedule.ref, {
          bonusHours: bonusHours > 0 ? bonusHours : admin.firestore.FieldValue.delete(),
          updatedAt: now,
          updatedBy: "migrate:type-a-bonus-cap",
        });
      }
    }
  }

  if (!dryRun) await writer.close();

  // 자부담 명세서(/api/reports/self-pay) 캐시는 reportSources 버전 게이팅을 쓴다.
  // 소스 데이터가 그대로면 배포 후에도 옛 규칙으로 계산된 요약을 계속 돌려주므로,
  // bonusHours가 바뀐 월의 schedules 버전을 올려 강제 재계산되게 한다.
  // (자부담 요약이 달라지는 월은 반드시 어떤 문서의 bonusHours가 바뀌므로 이 집합으로 충분하다.)
  if (!dryRun && affectedMonths.size > 0) {
    const batch = db.batch();
    for (const month of affectedMonths) {
      batch.set(
        db.collection("reportSources").doc(`schedules-${month}`),
        { version: admin.firestore.FieldValue.increment(1), updatedAt: now },
        { merge: true },
      );
    }
    await batch.commit();
  }

  console.log("");
  console.log(`활동지원·자부담 ${scheduleSnap.size}건 검사 / ${updated}건 bonusHours 조정 대상`);
  if (affectedMonths.size > 0) {
    console.log(`캐시 무효화 대상 월(${affectedMonths.size}): ${[...affectedMonths].sort().join(", ")}`);
  }
  console.log(dryRun ? "dry-run 모드 — 변경 없음." : "완료.");
}

main().then(() => process.exit(0)).catch((error) => {
  console.error(error);
  process.exit(1);
});
