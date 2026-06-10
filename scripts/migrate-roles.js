/* eslint-env node */
/*
 * 멀티롤 마이그레이션: 기존 users 문서에 roles 배열을 백필한다.
 *
 * 단일 `role`만 가진 레거시 문서를 `roles: [role]`로 채운다.
 * 이미 유효한 `roles` 배열이 있으면 건너뛴다.
 *
 * 자격증명은 서버 API와 동일한 환경변수를 사용한다:
 *   FIREBASE_SERVICE_ACCOUNT_KEY  (JSON 문자열)  또는
 *   FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY
 *
 * 사용:
 *   node scripts/migrate-roles.js --dry-run   # 변경 없이 미리보기
 *   node scripts/migrate-roles.js             # 실제 백필 수행
 *
 * 중요: 새 Firestore 규칙(users.list가 roles를 요구)을 배포하기 "전에" 실행할 것.
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트
const admin = require("firebase-admin");

const VALID_ROLES = ["admin", "staff", "coach", "worker"];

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

function normalizeRoles(data) {
  if (Array.isArray(data.roles)) {
    const filtered = data.roles.filter((r) => VALID_ROLES.includes(r));
    if (filtered.length > 0) return [...new Set(filtered)];
  }
  return VALID_ROLES.includes(data.role) ? [data.role] : [];
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");

  admin.initializeApp({
    credential: buildCredential(),
    projectId: process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  });
  const db = admin.firestore();

  const snap = await db.collection("users").get();
  let updated = 0;
  let skipped = 0;
  let invalid = 0;

  const writer = db.bulkWriter();
  snap.forEach((docSnap) => {
    const data = docSnap.data() || {};
    const alreadyValid = Array.isArray(data.roles)
      && data.roles.length > 0
      && data.roles.every((r) => VALID_ROLES.includes(r));
    if (alreadyValid) {
      skipped += 1;
      return;
    }
    const roles = normalizeRoles(data);
    if (roles.length === 0) {
      invalid += 1;
      console.warn(`  [skip] ${docSnap.id}: 유효한 role/roles 없음 (role=${JSON.stringify(data.role)})`);
      return;
    }
    updated += 1;
    console.log(`  [${dryRun ? "dry-run" : "update"}] ${docSnap.id}: roles=${JSON.stringify(roles)}`);
    if (!dryRun) {
      writer.set(docSnap.ref, { roles }, { merge: true });
    }
  });

  if (!dryRun) await writer.close();

  console.log("");
  console.log(`총 ${snap.size}개 / 백필 ${updated} / 건너뜀(이미 roles 있음) ${skipped} / 무효 ${invalid}`);
  console.log(dryRun ? "dry-run 모드 — 변경 없음." : "완료.");
}

main().then(() => process.exit(0)).catch((error) => {
  console.error(error);
  process.exit(1);
});
