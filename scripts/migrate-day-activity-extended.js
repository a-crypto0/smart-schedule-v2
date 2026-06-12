/* eslint-env node */
/*
 * 주간활동(확장형) 폐지 마이그레이션
 *
 * 1. schedules / patterns: service "주간활동(확장형)" → "주간활동"
 * 2. clients: serviceLimits["주간활동(확장형)"] → 주간활동ExtendedHours 필드로 이전
 *    (확장형 시간은 이후 활동지원 월 한도에서 자동 차감되어 계산된다)
 *
 * 자격증명은 서버 API와 동일한 환경변수를 사용한다:
 *   FIREBASE_SERVICE_ACCOUNT_KEY  (JSON 문자열)  또는
 *   FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY
 *
 * 사용:
 *   node scripts/migrate-day-activity-extended.js --dry-run   # 변경 없이 미리보기
 *   node scripts/migrate-day-activity-extended.js             # 실제 변환 수행
 *
 * 중요: "주간활동(확장형)"을 제거한 코드를 배포하기 "전에" 실행할 것.
 * (미실행 시 해당 일정의 수정·패턴 적용이 invalid-schedule-input으로 거부된다.)
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트
const admin = require("firebase-admin");

const LEGACY_SERVICE = "주간활동(확장형)";
const TARGET_SERVICE = "주간활동";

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

async function migrateServiceField(db, writer, collection, dryRun) {
  const snap = await db.collection(collection).where("service", "==", LEGACY_SERVICE).get();
  snap.forEach((docSnap) => {
    console.log(`  [${dryRun ? "dry-run" : "update"}] ${collection}/${docSnap.id}: service → ${TARGET_SERVICE}`);
    if (!dryRun) {
      writer.update(docSnap.ref, { service: TARGET_SERVICE });
    }
  });
  return snap.size;
}

async function migrateClientLimits(db, writer, dryRun) {
  const snap = await db.collection("clients").get();
  let updated = 0;
  snap.forEach((docSnap) => {
    const data = docSnap.data() || {};
    const legacyLimit = data.serviceLimits ? data.serviceLimits[LEGACY_SERVICE] : undefined;
    if (typeof legacyLimit !== "number") return;

    updated += 1;
    console.log(
      `  [${dryRun ? "dry-run" : "update"}] clients/${docSnap.id}: serviceLimits["${LEGACY_SERVICE}"]=${legacyLimit} → 주간활동ExtendedHours=${legacyLimit}`,
    );
    if (!dryRun) {
      writer.update(
        docSnap.ref,
        new admin.firestore.FieldPath("serviceLimits", LEGACY_SERVICE),
        admin.firestore.FieldValue.delete(),
        new admin.firestore.FieldPath("주간활동ExtendedHours"),
        legacyLimit,
      );
    }
  });
  return updated;
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");

  admin.initializeApp({
    credential: buildCredential(),
    projectId: process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  });
  const db = admin.firestore();
  const writer = db.bulkWriter();

  const scheduleCount = await migrateServiceField(db, writer, "schedules", dryRun);
  const patternCount = await migrateServiceField(db, writer, "patterns", dryRun);
  const clientCount = await migrateClientLimits(db, writer, dryRun);

  if (!dryRun) await writer.close();

  console.log("");
  console.log(`schedules ${scheduleCount} / patterns ${patternCount} / clients ${clientCount} 변환 대상`);
  console.log(dryRun ? "dry-run 모드 — 변경 없음." : "완료.");
}

main().then(() => process.exit(0)).catch((error) => {
  console.error(error);
  process.exit(1);
});
