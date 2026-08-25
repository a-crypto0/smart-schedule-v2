/* eslint-env node */
/*
 * 인력 디렉터리 요약(directories/workers) 백필·재구축.
 *
 * 달력·대시보드·설정은 활성 지원인력/주거코치 목록을 users에서 낱개로 읽었다(≈150건).
 * 전 센터 뷰어에게 내용이 똑같은 목록이라 인원수만큼 곱해져 무료 한도(읽기 50,000/일)를
 * 그냥 태웠다. 문서 1건으로 접으면 1건이 된다.
 *
 * 이후의 갱신은 /api/admin/* 이 users 쓰기와 **같은 batch**에서 처리한다. 이 스크립트는
 *  ① 전환 시점의 1회 백필,
 *  ② 요약이 원본과 어긋났을 때의 **복구 도구**다(원본에서 통째로 다시 만들어 덮어쓴다).
 *
 * 멱등하다. 클라이언트에 폴백이 있어(요약이 없으면 users 구독) 배포 순서가 어긋나도
 * 화면은 살아 있다 — 다만 폴백은 "없을 때"만 동작하지 "낡았을 때"는 잡지 못하므로,
 * 인력 목록이 이상하면 이 스크립트를 돌린다.
 *
 * 자격증명은 서버 API와 동일한 환경변수를 사용한다:
 *   FIREBASE_SERVICE_ACCOUNT_KEY  (JSON 문자열)  또는
 *   FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY
 *
 * 사용:
 *   node scripts/backfill-worker-directory.js --dry-run   # 변경 없이 미리보기
 *   node scripts/backfill-worker-directory.js             # 실제 생성/재구축
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트
const admin = require("firebase-admin");

const DIRECTORIES_COLLECTION = "directories";
const WORKER_DIRECTORY_DOC_ID = "workers";
const ALL_ROLES = ["admin", "staff", "coach", "worker"];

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

// ⚠️ src/domain/access/{roles,workerDirectory}.ts의 **미러**다. 이 스크립트는 CommonJS라
// TS 모듈을 직접 import할 수 없다. 원본의 포함 조건·투영 필드를 고치면 여기도 함께 고쳐야 한다.
function rolesOf(user) {
  const roles = Array.isArray(user.roles) ? user.roles.filter((r) => ALL_ROLES.includes(r)) : [];
  if (roles.length > 0) return [...new Set(roles)];
  return ALL_ROLES.includes(user.role) ? [user.role] : [];
}

function directoryEntryOf(user) {
  if (user.isActive !== true) return null;
  if (user.approvalStatus === "pending") return null;
  const roles = rolesOf(user);
  if (!roles.some((role) => role === "worker" || role === "coach")) return null;
  return {
    name: typeof user.name === "string" ? user.name : "",
    roles,
    ...(Array.isArray(user.organizations) && user.organizations.length > 0
      ? { organizations: user.organizations }
      : {}),
    ...(typeof user.memo === "string" && user.memo.length > 0 ? { memo: user.memo } : {}),
    ...(typeof user.createdAt === "string" ? { createdAt: user.createdAt } : {}),
  };
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  admin.initializeApp({ credential: buildCredential() });
  const db = admin.firestore();

  const snap = await db.collection("users").get();
  const entries = {};
  snap.forEach((docSnap) => {
    const entry = directoryEntryOf(docSnap.data() ?? {});
    if (entry) entries[docSnap.id] = entry;
  });

  const ids = Object.keys(entries).sort();
  console.log(`users ${snap.size}건 → 디렉터리 ${ids.length}명`);
  for (const id of ids) console.log(`  ${id}: ${entries[id].name} [${entries[id].roles.join("+")}]`);

  if (dryRun) {
    console.log("\n--dry-run — 쓰지 않았습니다.");
    return;
  }
  // merge 없이 통째로 덮어쓴다 — 비활성/삭제된 사람이 요약에 남지 않게 한다.
  await db.collection(DIRECTORIES_COLLECTION).doc(WORKER_DIRECTORY_DOC_ID).set({
    entries,
    updatedAt: new Date().toISOString(),
  });
  console.log(`\n디렉터리 ${ids.length}명을 기록했습니다.`);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
