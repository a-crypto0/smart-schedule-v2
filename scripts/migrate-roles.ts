// scripts/migrate-roles.ts
/*
 * 멀티롤 마이그레이션: 기존 users 문서에 roles 배열을 백필한다.
 *
 * 단일 `role`만 가진 레거시 문서를 `roles: [role]`로 채운다.
 * 이미 유효한 `roles` 배열이 있으면 건너뛴다.
 *
 * 역할 판정은 `@/domain/access/roles`를 그대로 쓴다 — 예전에는 이 파일이 `.js`라
 * `VALID_ROLES`와 `normalizeRoles`를 따로 들고 있었고, rules의 `rolesOf()`까지 합치면
 * 같은 규칙이 세 곳에 있었다.
 *
 * 역할은 권한을 가른다 — 다른 마이그레이션처럼 읽기 수를 먼저 보이고 `--yes`가 있어야 돌며,
 * 실제로 고칠 때는 문서마다 변경 전 값을 backups/migrations/에, 실행 요약 1건을 auditLogs에 남긴다(B5-021).
 *
 * 원본을 고치는 경로는 파생도 고친다(설계 D2-02 — E7 ③) — 인력 디렉터리(`directories/workers`)의 그 사람 항목이 고친 문서에서 나올
 * 항목과 다르면 사용자 쓰기와 **같은 배치**에서 함께 고친다(계획 `scripts/lib/rolesMigration.ts`, 쓰기 모양은 서버와 같은
 * `queueWorkerDirectoryUpdates`). 디렉터리가 완성본이 아니면 손대지 않는다 — 앱이 원본에서 다시 만든다.
 *
 * 자격증명은 서버 API와 동일한 환경변수를 쓴다(scripts/lib/firebaseAdmin.ts).
 *
 * ⚠️ rules와 서버가 다르게 보는 모양(빈 배열·모르는 값뿐·배열 아님 — `ROLE_SHAPES_NEEDING_REVIEW`)은 고치면 그 계정의 권한이
 * 옛 `role` 값으로 정해진다. 그런 문서가 하나라도 있으면 목록을 보이고 **아무것도 쓰지 않고 멈춘다** — 사람이 각 계정의 `role`이
 * 맞는지(관리 › 지원인력·계정) 확인한 뒤 `--roles-reviewed`를 붙여 다시 돌린다(설계 D3-02).
 *
 * 사용:
 *   npm run migrate:roles -- --dry-run --yes   # 변경 없이 미리보기
 *   npm run migrate:roles -- --yes             # 실제 백필 수행
 *   npm run migrate:roles -- --yes --roles-reviewed   # 확인할 목록의 role을 사람이 본 뒤
 *
 * 중요: 새 Firestore 규칙(users.list가 roles를 요구)을 배포하기 "전에" 실행할 것.
 */
import { FieldPath } from "firebase-admin/firestore";
import { ROLE_SHAPES_NEEDING_REVIEW, rolesShape } from "@/domain/access/roles";
import { DIRECTORIES_COLLECTION, WORKER_DIRECTORY_DOC_ID } from "@/domain/access/workerDirectory";
import { queueWorkerDirectoryUpdates } from "@/server/directory/workerDirectory";
import { getMigrationDb } from "./lib/firebaseAdmin";
import {
  confirmEstimatedReads,
  openMigrationChangeLog,
  parseDryRun,
  recordMigrationAudit,
  runMigration,
} from "./lib/migrationRunner";
import { planRolesMigration } from "./lib/rolesMigration";

const MIGRATION = "migrate:roles";
const REVIEWED_FLAG = "--roles-reviewed";
/** 한 배치의 사용자 수 — 사용자 쓰기 + 디렉터리 병합 1건이 배치 상한(500) 안에 들게. */
const USERS_PER_BATCH = 400;

async function main(): Promise<void> {
  const dryRun = parseDryRun();
  const db = getMigrationDb();
  const directoryRef = db.collection(DIRECTORIES_COLLECTION).doc(WORKER_DIRECTORY_DOC_ID);
  await confirmEstimatedReads([
    { label: "users", query: db.collection("users") },
    { label: "인력 디렉터리", query: db.collection(DIRECTORIES_COLLECTION).where(FieldPath.documentId(), "==", WORKER_DIRECTORY_DOC_ID) },
  ]);
  const now = new Date().toISOString();
  const snap = await db.collection("users").get();

  const review = snap.docs.filter((docSnap) => ROLE_SHAPES_NEEDING_REVIEW.includes(rolesShape(docSnap.data().roles)));
  if (review.length > 0) {
    console.log(`rules와 서버가 다르게 보는 roles ${review.length}건 — 고치면 아래 role 값이 그 계정의 권한이 된다:`);
    for (const docSnap of review) {
      const data = docSnap.data();
      console.log(`  ${docSnap.id}: ${rolesShape(data.roles)} roles=${JSON.stringify(data.roles)} → role=${JSON.stringify(data.role)}`);
    }
    if (!process.argv.includes(REVIEWED_FLAG)) {
      throw new Error(`각 계정의 role이 맞는지 확인한 뒤 ${REVIEWED_FLAG}를 붙여 다시 돌리세요 — 아무것도 쓰지 않았습니다.`);
    }
  }

  const changeLog = openMigrationChangeLog(MIGRATION, { dryRun, now });
  const plan = planRolesMigration(
    snap.docs.map((docSnap) => ({ id: docSnap.id, data: docSnap.data() })),
    (await directoryRef.get()).data(),
  );
  const users = new Map(snap.docs.map((docSnap) => [docSnap.id, docSnap.data()]));
  for (const id of plan.invalid) {
    console.warn(`  [skip] ${id}: 유효한 role/roles 없음 (role=${JSON.stringify(users.get(id)?.role)})`);
  }

  let directoryFixes = 0;
  for (let start = 0; start < plan.updates.length; start += USERS_PER_BATCH) {
    const chunk = plan.updates.slice(start, start + USERS_PER_BATCH);
    const writer = db.batch();
    for (const update of chunk) {
      console.log(`  [${dryRun ? "dry-run" : "update"}] ${update.id}: roles=${JSON.stringify(update.roles)}`);
      changeLog.record({ path: `users/${update.id}`, before: { roles: update.beforeRoles }, after: { roles: update.roles } });
      writer.set(db.collection("users").doc(update.id), { roles: update.roles }, { merge: true });
    }
    const directoryUpdates = chunk.filter((update) => update.directory);
    for (const update of directoryUpdates) {
      console.log(`  [${dryRun ? "dry-run" : "update"}] 디렉터리 ${update.id}: ${update.directory?.after ? "항목 고침" : "항목 지움"}`);
      changeLog.record({ path: `${DIRECTORIES_COLLECTION}/${WORKER_DIRECTORY_DOC_ID}#entries.${update.id}`, before: { entry: update.directory?.before ?? null }, after: { entry: update.directory?.after ?? null } });
    }
    directoryFixes += directoryUpdates.length;
    queueWorkerDirectoryUpdates(writer, db, directoryUpdates.map((update) => ({
      uid: update.id,
      user: { ...users.get(update.id), roles: update.roles },
    })), now);
    if (!dryRun) await writer.commit();
  }

  changeLog.close();
  await recordMigrationAudit(db, MIGRATION, changeLog, { dryRun, now });

  console.log("");
  console.log(`총 ${snap.size}개 / 백필 ${plan.updates.length} / 건너뜀(이미 roles 있음) ${plan.skipped} / 무효 ${plan.invalid.length}`);
  console.log(plan.directoryIncomplete
    ? "인력 디렉터리가 완성본이 아니라 손대지 않았다 — 앱이 원본에서 다시 만든다."
    : `인력 디렉터리 항목 고침 ${directoryFixes}(낡은 항목만 — 백필만으로는 항목이 바뀌지 않는다).`);
  if (changeLog.file) console.log(`변경 전 값: ${changeLog.file} (만든 사람만 읽을 수 있음)`);
  console.log(dryRun ? "dry-run 모드 — 변경 없음." : "완료.");
}

runMigration(main);
