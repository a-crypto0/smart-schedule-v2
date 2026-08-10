/* eslint-env node */
/*
 * 실근무·가산 시간 백필 마이그레이션 (30분 격자 · 공휴일 가산 반올림 · 휴게 공제 비례)
 *
 * 변경 내용(src/domain/schedule/workCalculation.ts와 동일 로직):
 *  1) 활동지원 공휴일/일요일 가산을 반올림된 0.5h 실근무 기준으로 계산
 *     (예: 16:50~17:10 = 20분 → 30분 → 공휴일 가산 0.25h). bonusHours 재계산.
 *  2) 돌봄코치·일용근로 휴게 공제를 4시간마다 30분으로 상한 없이 비례 적용
 *     (기존엔 13h 이상 90분 고정). hours(실근무) + bonusHours 재계산.
 *  3) **자부담 30분 격자**(2026-08-09): 자부담도 활동지원과 같이 실근무·가산 기준시간을
 *     30분 단위로 반올림한다. 규칙 변경 전에 저장된 자부담 근무는 격자를 벗어난 hours를
 *     들고 있으므로(예: 55분) 이 스크립트로 재계산해야 현황·명세서 표시가 맞는다.
 *
 * 전체 재계산 방식이라 여러 번 실행해도 같은 결과가 나온다(멱등).
 *
 * ⚠ 주의: 2)는 13h 이상 돌봄코치·일용근로 근무의 과거 hours를 바꾸므로 과거 급여
 *   재계산에 영향을 줄 수 있다. 반드시 --dry-run으로 영향 문서/월을 먼저 확인할 것.
 *
 * ⚠ 기존 scripts/migrate-type-a-bonus-cap.js는 야간+휴일 가산을 합산하는 구버전
 *   로직이라 현재 규칙과 맞지 않는다. 활동지원·자부담 bonusHours 재계산은 이 스크립트를 쓸 것.
 *
 * 자격증명은 서버 API와 동일한 환경변수를 사용한다:
 *   FIREBASE_SERVICE_ACCOUNT_KEY  (JSON 문자열)  또는
 *   FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY
 *
 * 사용:
 *   node scripts/migrate-recalc-surcharge-break.js --dry-run   # 변경 없이 미리보기
 *   node scripts/migrate-recalc-surcharge-break.js             # 실제 변환 수행
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트
const admin = require("firebase-admin");

const TYPE_A_SERVICES = new Set(["활동지원", "자부담"]);
const BREAK_SERVICES = new Set(["돌봄코치", "일용근로"]);
const NO_BONUS_SERVICES = new Set(["시니어", "주간활동", "데이케어"]);
const LTC_SERVICES = new Set(["방문요양", "데이케어", "방문목욕"]); // 일요일 0.3x
const HALF_HOUR_ROUNDING_SERVICES = new Set(["활동지원", "자부담"]);
const DAILY_BONUS_CAP_MINUTES = 4 * 60;
const TARGET_SERVICES = [...TYPE_A_SERVICES, ...BREAK_SERVICES];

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

function calcNightMinutes(startMin, endMin) {
  return overlap(startMin, endMin, 1320, 1440) + overlap(startMin, endMin, 0, 360);
}

function roundMinutesToHalfHour(minutes) {
  return Math.round(minutes / 30) * 30;
}

function calcBreakMinutes(rawMin, service) {
  if (!BREAK_SERVICES.has(service)) return 0;
  if (rawMin < 4 * 60) return 0;
  return 30 * Math.floor((rawMin + 30) / 270);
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

function calcSegmentBonusMinutes(seg, service, holidaySet, effectiveSegMin) {
  if (NO_BONUS_SERVICES.has(service)) return 0;
  const nightMin = calcNightMinutes(seg.startMin, seg.endMin);
  const isHol = holidaySet.has(seg.date);
  const isSun = isSundayDate(seg.date);

  if (TYPE_A_SERVICES.has(service)) {
    if (isHol || isSun) return effectiveSegMin * 0.5;
    const nightBase = HALF_HOUR_ROUNDING_SERVICES.has(service) ? roundMinutesToHalfHour(nightMin) : nightMin;
    return nightBase * 0.5;
  }

  let bonusMin = nightMin * 0.5;
  if (isHol) {
    bonusMin += effectiveSegMin * 0.5;
  } else if (isSun) {
    bonusMin += effectiveSegMin * (LTC_SERVICES.has(service) ? 0.3 : 0.5);
  }
  return bonusMin;
}

/** 세그먼트별 가산 분 (자정 넘김이면 시작일·익일 두 세그먼트로 분리) */
function calcSegmentBonuses(schedule, holidaySet) {
  const segs = splitAtMidnight(schedule);
  const totalRaw = segs.reduce((s, seg) => s + seg.rawMin, 0);
  const breakMin = calcBreakMinutes(totalRaw, schedule.service);
  const roundBonusBase = HALF_HOUR_ROUNDING_SERVICES.has(schedule.service);
  return segs.map((seg) => {
    const rawEffectiveSegMin = totalRaw > 0 ? seg.rawMin - breakMin * (seg.rawMin / totalRaw) : 0;
    const effectiveSegMin = roundBonusBase ? roundMinutesToHalfHour(rawEffectiveSegMin) : rawEffectiveSegMin;
    return {
      date: seg.date,
      startMin: seg.startMin,
      bonusMin: calcSegmentBonusMinutes(seg, schedule.service, holidaySet, effectiveSegMin),
    };
  });
}

/** 캡 적용 전 가산 분 합계 (BREAK 등 비-TYPE_A 서비스는 단건 그대로) */
function calcUncappedBonusMinutes(schedule, holidaySet) {
  return calcSegmentBonuses(schedule, holidaySet).reduce((s, seg) => s + seg.bonusMin, 0);
}

/** 실근무 분 (raw - 휴게). 활동지원만 0.5h 반올림 */
function calcEffectiveMinutes(schedule) {
  const rawMinutes = splitAtMidnight(schedule).reduce((s, seg) => s + seg.rawMin, 0);
  const breakMinutes = calcBreakMinutes(rawMinutes, schedule.service);
  const effective = rawMinutes - breakMinutes;
  return HALF_HOUR_ROUNDING_SERVICES.has(schedule.service) ? roundMinutesToHalfHour(effective) : effective;
}

/** 활동지원·자부담 가산 일 4h 캡을 근무자+날짜(+split 시 세그먼트 날짜) 단위로 배분 */
function allocateTypeADayBonusMinutes(schedules, holidaySet) {
  const groups = new Map();
  const pushUnit = (key, unit) => {
    const group = groups.get(key);
    if (group) group.push(unit);
    else groups.set(key, [unit]);
  };

  for (const schedule of schedules) {
    if (!TYPE_A_SERVICES.has(schedule.service)) continue;
    const segments = calcSegmentBonuses(schedule, holidaySet);
    if (schedule.splitBonusAtMidnight) {
      for (const seg of segments) {
        if (seg.bonusMin <= 0) continue;
        pushUnit(`${schedule.workerId}|${seg.date}`, {
          scheduleId: schedule.id,
          service: schedule.service,
          startMin: seg.startMin,
          uncappedMin: seg.bonusMin,
        });
      }
    } else {
      pushUnit(`${schedule.workerId}|${schedule.date}`, {
        scheduleId: schedule.id,
        service: schedule.service,
        startMin: toMin(schedule.startTime),
        uncappedMin: segments.reduce((s, seg) => s + seg.bonusMin, 0),
      });
    }
  }

  const allocated = new Map();
  for (const group of groups.values()) {
    group.sort((a, b) => {
      const pa = a.service === "자부담" ? 1 : 0;
      const pb = b.service === "자부담" ? 1 : 0;
      if (pa !== pb) return pa - pb;
      if (a.startMin !== b.startMin) return a.startMin - b.startMin;
      return a.scheduleId.localeCompare(b.scheduleId);
    });
    let remaining = DAILY_BONUS_CAP_MINUTES;
    for (const unit of group) {
      const minutes = Math.min(unit.uncappedMin, remaining);
      allocated.set(unit.scheduleId, (allocated.get(unit.scheduleId) ?? 0) + minutes);
      remaining -= minutes;
    }
  }
  return allocated;
}

// ── 실행 ────────────────────────────────────────────────────────────────────

async function main() {
  const dryRun = process.argv.includes("--dry-run");

  admin.initializeApp({
    credential: buildCredential(),
    projectId: process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  });
  const db = admin.firestore();
  const writer = db.bulkWriter();

  const [scheduleSnap, holidaySnap] = await Promise.all([
    db.collection("schedules").where("service", "in", TARGET_SERVICES).get(),
    db.collection("holidays").get(),
  ]);
  const holidaySet = new Set(holidaySnap.docs.map((doc) => doc.id));

  const typeA = [];
  const breakSvc = [];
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
      splitBonusAtMidnight: data.splitBonusAtMidnight === true,
      service: data.service,
      hours: typeof data.hours === "number" ? data.hours : 0,
      bonusHours: typeof data.bonusHours === "number" ? data.bonusHours : 0,
    };
    if (TYPE_A_SERVICES.has(schedule.service)) typeA.push(schedule);
    else if (BREAK_SERVICES.has(schedule.service)) breakSvc.push(schedule);
  });

  const now = new Date().toISOString();
  const affectedMonths = new Set();
  let updated = 0;

  const markUpdate = (schedule, updateFields, logMsg) => {
    updated += 1;
    affectedMonths.add(schedule.date.slice(0, 7)); // "YYYY-MM"
    console.log(`  [${dryRun ? "dry-run" : "update"}] schedules/${schedule.id} (${schedule.date} ${schedule.service}): ${logMsg}`);
    if (!dryRun) {
      writer.update(schedule.ref, { ...updateFields, updatedAt: now, updatedBy: "migrate:recalc-surcharge-break" });
    }
  };

  // 1) 활동지원·자부담 — bonusHours 재계산 (hours는 변경 없음)
  const allocation = allocateTypeADayBonusMinutes(typeA, holidaySet);
  for (const schedule of typeA) {
    const bonusHours = (allocation.get(schedule.id) ?? 0) / 60;
    if (Math.abs(schedule.bonusHours - bonusHours) <= 1e-9) continue;
    markUpdate(
      schedule,
      { bonusHours: bonusHours > 0 ? bonusHours : admin.firestore.FieldValue.delete() },
      `bonusHours ${schedule.bonusHours} → ${bonusHours > 0 ? bonusHours : "(삭제)"}`,
    );
  }

  // 2) 돌봄코치·일용근로 — hours(실근무) + bonusHours 재계산
  for (const schedule of breakSvc) {
    const hours = calcEffectiveMinutes(schedule) / 60;
    const bonusHours = calcUncappedBonusMinutes(schedule, holidaySet) / 60;
    const hoursChanged = Math.abs(schedule.hours - hours) > 1e-9;
    const bonusChanged = Math.abs(schedule.bonusHours - bonusHours) > 1e-9;
    if (!hoursChanged && !bonusChanged) continue;
    const fields = {};
    if (hoursChanged) fields.hours = hours;
    if (bonusChanged) fields.bonusHours = bonusHours > 0 ? bonusHours : admin.firestore.FieldValue.delete();
    markUpdate(
      schedule,
      fields,
      `${hoursChanged ? `hours ${schedule.hours} → ${hours}` : ""}${hoursChanged && bonusChanged ? ", " : ""}${bonusChanged ? `bonusHours ${schedule.bonusHours} → ${bonusHours > 0 ? bonusHours : "(삭제)"}` : ""}`,
    );
  }

  if (!dryRun) await writer.close();

  // 급여·자부담 명세서 캐시(reportSources 버전 게이팅) 무효화 — 값이 바뀐 월만.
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
  console.log(`활동지원·자부담 ${typeA.length}건 / 돌봄코치·일용근로 ${breakSvc.length}건 검사 / ${updated}건 조정 대상`);
  if (affectedMonths.size > 0) {
    console.log(`캐시 무효화 대상 월(${affectedMonths.size}): ${[...affectedMonths].sort().join(", ")}`);
  }
  console.log(dryRun ? "dry-run 모드 — 변경 없음." : "완료.");
}

main().then(() => process.exit(0)).catch((error) => {
  console.error(error);
  process.exit(1);
});
