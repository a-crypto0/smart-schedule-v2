/* eslint-env node */
/*
 * 자정 기준 가산 분할 정산(splitBonusAtMidnight) 백필 마이그레이션
 *
 * 대상자(clients) 설정에 splitBonusAtMidnight=true 를 켜면, 그 대상자의 활동지원·자부담
 * 자정 넘김 근무는 가산 일 4h 캡을 "시작일 합산"이 아니라 "자정 기준 날짜별"로 적용한다
 * (예: 토 10:00~일 07:00 → 토 야간 1h + 일 3.5h = 4.5h). 새 저장/수정은 서버가 대상자
 * 설정을 근무 문서에 denormalize(splitBonusAtMidnight) 하지만, 설정을 켜기 전에 이미
 * 저장된 근무는 옛 규칙(시작일 합산 캡)의 bonusHours를 유지한다.
 *
 * 이 스크립트는 splitBonusAtMidnight 대상자의 기존 schedules 문서에 플래그를 denormalize
 * 하고 bonusHours를 새 규칙대로 재계산하며, 값이 바뀐 월의 자부담 명세서 캐시를 무효화한다.
 * (src/utils/workCalculation.ts의 allocateTypeADayBonusMinutes와 동일 로직)
 *
 * 자격증명은 서버 API와 동일한 환경변수를 사용한다:
 *   FIREBASE_SERVICE_ACCOUNT_KEY  (JSON 문자열)  또는
 *   FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY
 *
 * 사용:
 *   node scripts/migrate-midnight-split.js --dry-run   # 변경 없이 미리보기
 *   node scripts/migrate-midnight-split.js             # 실제 변환 수행
 *
 * 미실행 상태의 기존 근무는 다음 수정/삭제 시점에 서버가 자동 재배분하지만, 요약 화면
 * 표시를 즉시 맞추려면 대상자 설정을 켠 뒤 실행할 것. (자부담 명세서는 실시간 재계산이나
 * reportSources 버전 게이팅 캐시라 소스가 안 바뀐 월은 이 스크립트의 캐시 bump로 재계산된다)
 */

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

function roundMinutesToHalfHour(minutes) {
  return Math.round(minutes / 30) * 30;
}

/**
 * 세그먼트별 가산 분 (야간 0.5x, 공휴일/일요일 0.5x — 야간과 겹쳐 인정 안 함) — TYPE_A 전용
 *
 * TYPE_A는 기본시간을 30분 격자로 반올림하므로 가산 기준시간도 같은 격자를 쓴다
 * (원본 workCalculation.calcSegmentBonuses와 동일). 이 미러는 반올림이 빠져 있어
 * 원본과 어긋나 있었다 — 2026-08-09 자부담을 격자 대상에 넣으면서 함께 맞췄다.
 */
function calcSegmentBonuses(schedule, holidaySet) {
  return splitAtMidnight(schedule).map((seg) => {
    const nightMin = overlap(seg.startMin, seg.endMin, 1320, 1440) + overlap(seg.startMin, seg.endMin, 0, 360);
    let bonusMin = roundMinutesToHalfHour(nightMin) * 0.5;
    if (holidaySet.has(seg.date) || isSundayDate(seg.date)) {
      // TYPE_A는 휴게 공제가 없어 실근무 = raw다.
      bonusMin = roundMinutesToHalfHour(seg.rawMin) * 0.5;
    }
    return { date: seg.date, startMin: seg.startMin, bonusMin };
  });
}

/** allocateTypeADayBonusMinutes 미러: 근무별 가산을 단위로 펼쳐 (근무자|날짜) 그룹 4h 캡 배분 */
function allocateGroupBonuses(schedules, holidaySet) {
  const groups = new Map();
  const pushUnit = (key, unit) => {
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(unit);
  };

  for (const schedule of schedules) {
    const segments = calcSegmentBonuses(schedule, holidaySet);
    if (schedule.splitBonusAtMidnight) {
      for (const seg of segments) {
        if (seg.bonusMin <= 0) continue;
        pushUnit(`${schedule.workerId}|${seg.date}`, {
          id: schedule.id, service: schedule.service, startMin: seg.startMin, uncappedMin: seg.bonusMin,
        });
      }
    } else {
      pushUnit(`${schedule.workerId}|${schedule.date}`, {
        id: schedule.id, service: schedule.service, startMin: toMin(schedule.startTime),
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
      return a.id.localeCompare(b.id);
    });
    let remaining = DAILY_BONUS_CAP_MINUTES;
    for (const unit of group) {
      const minutes = Math.min(unit.uncappedMin, remaining);
      allocated.set(unit.id, (allocated.get(unit.id) || 0) + minutes);
      remaining -= minutes;
    }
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

  const [clientSnap, scheduleSnap, holidaySnap] = await Promise.all([
    db.collection("clients").where("splitBonusAtMidnight", "==", true).get(),
    db.collection("schedules").where("service", "in", TYPE_A_SERVICES).get(),
    db.collection("holidays").get(),
  ]);
  const splitClientIds = new Set(clientSnap.docs.map((doc) => doc.id));
  const holidaySet = new Set(holidaySnap.docs.map((doc) => doc.id));

  if (splitClientIds.size === 0) {
    console.log("splitBonusAtMidnight 대상자가 없습니다 — 변경할 근무가 없습니다.");
    process.exit(0);
  }

  // 재배분은 근무자·날짜 그룹 단위이므로 대상자 무관 전체 TYPE_A 근무로 배분하고(캡 공유),
  // 문서 갱신은 split 대상자 근무 + 그 재배분으로 값이 바뀐 형제 근무를 대상으로 한다.
  const schedules = scheduleSnap.docs.map((docSnap) => {
    const data = docSnap.data() || {};
    return {
      id: docSnap.id,
      ref: docSnap.ref,
      workerId: data.workerId,
      clientId: data.clientId,
      date: data.date,
      startTime: data.startTime,
      endTime: data.endTime,
      isOvernightEnd: data.isOvernightEnd === true,
      service: data.service,
      bonusHours: typeof data.bonusHours === "number" ? data.bonusHours : 0,
      storedSplit: data.splitBonusAtMidnight === true,
      splitBonusAtMidnight: splitClientIds.has(data.clientId),
    };
  });

  const allocation = allocateGroupBonuses(schedules, holidaySet);

  const now = new Date().toISOString();
  const affectedMonths = new Set();
  let updated = 0;
  for (const schedule of schedules) {
    const bonusHours = (allocation.get(schedule.id) || 0) / 60;
    const bonusChanged = Math.abs(schedule.bonusHours - bonusHours) > 1e-9;
    const flagChanged = schedule.storedSplit !== schedule.splitBonusAtMidnight;
    if (!bonusChanged && !flagChanged) continue;
    updated += 1;
    affectedMonths.add(schedule.date.slice(0, 7)); // "YYYY-MM"
    console.log(
      `  [${dryRun ? "dry-run" : "update"}] schedules/${schedule.id} (${schedule.date} ${schedule.service}): ` +
      `bonusHours ${schedule.bonusHours} → ${bonusHours > 0 ? bonusHours : "(삭제)"}` +
      (flagChanged ? `, split ${schedule.storedSplit} → ${schedule.splitBonusAtMidnight}` : ""),
    );
    if (!dryRun) {
      writer.update(schedule.ref, {
        bonusHours: bonusHours > 0 ? bonusHours : admin.firestore.FieldValue.delete(),
        splitBonusAtMidnight: schedule.splitBonusAtMidnight
          ? true
          : admin.firestore.FieldValue.delete(),
        updatedAt: now,
        updatedBy: "migrate:midnight-split",
      });
    }
  }

  if (!dryRun) await writer.close();

  // 자부담 명세서(/api/reports/self-pay) 캐시는 reportSources 버전 게이팅을 쓴다.
  // bonusHours가 바뀐 월의 schedules 버전을 올려 강제 재계산되게 한다.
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
  console.log(`splitBonusAtMidnight 대상자 ${splitClientIds.size}명 / 활동지원·자부담 ${scheduleSnap.size}건 검사 / ${updated}건 조정 대상`);
  if (affectedMonths.size > 0) {
    console.log(`캐시 무효화 대상 월(${affectedMonths.size}): ${[...affectedMonths].sort().join(", ")}`);
  }
  console.log(dryRun ? "dry-run 모드 — 변경 없음." : "완료.");
}

main().then(() => process.exit(0)).catch((error) => {
  console.error(error);
  process.exit(1);
});
