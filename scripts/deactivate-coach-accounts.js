/* eslint-env node */
/*
 * 주거코치(coach) 전용 계정 비활성화 스크립트.
 *
 * 주거코치 기능을 앱에서 숨김 처리(HOUSE_COACH_ENABLED=false)하면서,
 * 보유 역할이 "coach 하나뿐"인 계정은 더 이상 할 수 있는 일이 없으므로 로그인 자체를 막는다.
 * (coach + worker 처럼 다른 역할을 함께 가진 겸직 계정은 worker 업무가 남아 있으므로 건드리지 않는다.)
 *
 * `users.isActive`를 false로 내릴 뿐 문서를 삭제하지 않으므로 되돌릴 수 있다.
 * 복원 시에는 설정 > 계정 관리의 "비활성 계정" 목록에서 "활성화"로 되살리거나,
 * 주거코치 기능을 다시 켠(HOUSE_COACH_ENABLED=true) 뒤 수동으로 활성화한다.
 *
 * 자격증명은 서버 API와 동일한 환경변수를 사용한다:
 *   FIREBASE_SERVICE_ACCOUNT_KEY  (JSON 문자열)  또는
 *   FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY
 *
 * 사용:
 *   node scripts/deactivate-coach-accounts.js --dry-run   # 변경 없이 미리보기
 *   node scripts/deactivate-coach-accounts.js             # 실제 비활성화 수행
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

// roles 우선, 없으면 레거시 role 단일값으로 폴백 (src/utils/roles.ts getUserRoles 와 동일 의미)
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
  let deactivated = 0;
  let alreadyInactive = 0;
  let skipped = 0;

  const writer = db.bulkWriter();
  snap.forEach((docSnap) => {
    const data = docSnap.data() || {};
    const roles = normalizeRoles(data);
    const isCoachOnly = roles.length === 1 && roles[0] === "coach";
    if (!isCoachOnly) {
      skipped += 1;
      return;
    }
    if (data.isActive === false) {
      alreadyInactive += 1;
      console.log(`  [skip] ${docSnap.id}: 이미 비활성 (name=${JSON.stringify(data.name)})`);
      return;
    }
    deactivated += 1;
    console.log(`  [${dryRun ? "dry-run" : "update"}] ${docSnap.id}: 주거코치 전용 계정 비활성화 (name=${JSON.stringify(data.name)})`);
    if (!dryRun) {
      writer.set(docSnap.ref, { isActive: false }, { merge: true });
    }
  });

  if (!dryRun) await writer.close();

  console.log("");
  console.log(`총 ${snap.size}개 / 비활성화 ${deactivated} / 이미 비활성 ${alreadyInactive} / 대상 아님 ${skipped}`);
  console.log(dryRun ? "dry-run 모드 — 변경 없음." : "완료.");
}

main().then(() => process.exit(0)).catch((error) => {
  console.error(error);
  process.exit(1);
});
