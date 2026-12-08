// scripts/check-roles-data.js
/* eslint-env node */
/*
 * Firestore users 역할 데이터 품질 검사.
 *
 * 자격증명은 서버 API와 동일한 환경변수를 사용한다:
 *   FIREBASE_SERVICE_ACCOUNT_KEY  (JSON 문자열)  또는
 *   FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY
 *
 * 사용:
 *   node scripts/check-roles-data.js
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트
const admin = require("firebase-admin");
// eslint-disable-next-line @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트
const { announceFirebaseTarget } = require("./lib/firebaseTarget.js");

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

function validateUserDoc(id, data) {
  const issues = [];
  if (typeof data.uid !== "string" || data.uid.length === 0) issues.push("uid missing or not string");
  if (data.uid && data.uid !== id) issues.push(`uid mismatch (${data.uid})`);
  if (typeof data.role !== "string" || !VALID_ROLES.includes(data.role)) issues.push("role missing or invalid");
  if (!Array.isArray(data.roles)) {
    issues.push("roles missing or not array");
  } else {
    if (data.roles.length === 0) issues.push("roles empty");
    const invalidRoles = data.roles.filter((role) => !VALID_ROLES.includes(role));
    if (invalidRoles.length > 0) issues.push(`roles contains invalid values: ${JSON.stringify(invalidRoles)}`);
    if (new Set(data.roles).size !== data.roles.length) issues.push("roles contains duplicates");
    if (typeof data.role === "string" && VALID_ROLES.includes(data.role) && !data.roles.includes(data.role)) {
      issues.push("roles does not include primary role");
    }
  }
  if (typeof data.isActive !== "boolean") issues.push("isActive missing or not boolean");
  if (typeof data.name !== "string" || data.name.length === 0) issues.push("name missing or not string");
  return issues;
}

async function main() {
  announceFirebaseTarget();
  admin.initializeApp({
    credential: buildCredential(),
    projectId: process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  });
  const db = admin.firestore();
  const snap = await db.collection("users").get();
  const invalid = [];
  snap.forEach((docSnap) => {
    const issues = validateUserDoc(docSnap.id, docSnap.data() || {});
    if (issues.length > 0) invalid.push({ id: docSnap.id, issues });
  });

  invalid.forEach(({ id, issues }) => {
    console.error(`INVALID users/${id}: ${issues.join("; ")}`);
  });
  console.log(`users 검사 완료: 총 ${snap.size}개 / 정상 ${snap.size - invalid.length}개 / 문제 ${invalid.length}개`);
  if (invalid.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
