/* eslint-env node */
/*
 * 공휴일 연 단위 색인(holidayIndex/{YYYY}) 백필.
 *
 * 달력은 공휴일을 낱개 문서로 읽었다(연 15~20건 × 2개년). 전 사용자에게 내용이 똑같은
 * 참조 데이터라 인원수만큼 곱해져 무료 한도(읽기 50,000/일)를 그냥 태웠다. 연 1건짜리
 * 파생 문서로 접으면 2건이 된다.
 *
 * 이후의 갱신은 /api/holidays가 원본 쓰기와 **같은 batch/transaction**에서 처리한다.
 * 이 스크립트는 전환 시점에 이미 저장돼 있는 공휴일을 한 번 옮기기 위한 것이다.
 *
 * 멱등하다 — 매번 원본에서 통째로 다시 만들어 덮어쓴다(부분 갱신이 아니라 set).
 * 클라이언트에 폴백이 있어(색인이 없으면 원본 구독) 배포 순서가 어긋나도 화면은 살아 있다.
 *
 * 자격증명은 서버 API와 동일한 환경변수를 사용한다:
 *   FIREBASE_SERVICE_ACCOUNT_KEY  (JSON 문자열)  또는
 *   FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY
 *
 * 사용:
 *   node scripts/backfill-holiday-index.js --dry-run   # 변경 없이 미리보기
 *   node scripts/backfill-holiday-index.js             # 실제 생성
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트
const admin = require("firebase-admin");

const HOLIDAY_INDEX_COLLECTION = "holidayIndex";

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

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  admin.initializeApp({ credential: buildCredential() });
  const db = admin.firestore();

  const snap = await db.collection("holidays").get();
  // 연도별로 모은다. 문서 id가 "YYYY-MM-DD"라 앞 4자리가 연도다.
  const byYear = new Map();
  snap.forEach((docSnap) => {
    const date = docSnap.id;
    const name = docSnap.data()?.name;
    if (typeof name !== "string") return;
    const year = date.slice(0, 4);
    const dates = byYear.get(year) ?? {};
    dates[date] = name;
    byYear.set(year, dates);
  });

  const years = [...byYear.keys()].sort();
  console.log(`공휴일 원본 ${snap.size}건 → 색인 ${years.length}개 연도`);
  for (const year of years) {
    console.log(`  ${year}: ${Object.keys(byYear.get(year)).length}건`);
  }
  if (years.length === 0) {
    console.log("옮길 공휴일이 없습니다. (색인 없이도 달력은 원본 폴백으로 동작합니다.)");
    return;
  }
  if (dryRun) {
    console.log("\n--dry-run — 쓰지 않았습니다.");
    return;
  }

  const now = new Date().toISOString();
  const batch = db.batch();
  for (const year of years) {
    // merge 없이 통째로 덮어쓴다 — 원본에서 지워진 날짜가 색인에 남지 않게 한다.
    batch.set(db.collection(HOLIDAY_INDEX_COLLECTION).doc(year), {
      dates: byYear.get(year),
      updatedAt: now,
    });
  }
  await batch.commit();
  console.log(`\n색인 ${years.length}건을 생성했습니다.`);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
