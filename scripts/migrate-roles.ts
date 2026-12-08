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
import { getUserRoles, ROLE_SHAPES_NEEDING_REVIEW, rolesShape } from "@/domain/access/roles";
import { getMigrationDb } from "./lib/firebaseAdmin";
import {
  confirmEstimatedReads,
  openMigrationChangeLog,
  parseDryRun,
  recordMigrationAudit,
  runMigration,
} from "./lib/migrationRunner";

const MIGRATION = "migrate:roles";
const REVIEWED_FLAG = "--roles-reviewed";

async function main(): Promise<void> {
  const dryRun = parseDryRun();
  const db = getMigrationDb();
  await confirmEstimatedReads([{ label: "users", query: db.collection("users") }]);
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
  let updated = 0;
  let skipped = 0;
  let invalid = 0;

  const writer = db.bulkWriter();
  snap.forEach((docSnap) => {
    const data = docSnap.data();
    if (rolesShape(data.roles) === "valid") {
      skipped += 1;
      return;
    }
    const roles = getUserRoles({ role: data.role, roles: data.roles });
    if (roles.length === 0) {
      invalid += 1;
      console.warn(`  [skip] ${docSnap.id}: 유효한 role/roles 없음 (role=${JSON.stringify(data.role)})`);
      return;
    }
    updated += 1;
    console.log(`  [${dryRun ? "dry-run" : "update"}] ${docSnap.id}: roles=${JSON.stringify(roles)}`);
    changeLog.record({ path: `users/${docSnap.id}`, before: { roles: data.roles ?? null }, after: { roles } });
    if (!dryRun) {
      writer.set(docSnap.ref, { roles }, { merge: true });
    }
  });

  if (!dryRun) await writer.close();
  changeLog.close();
  await recordMigrationAudit(db, MIGRATION, changeLog, { dryRun, now });

  console.log("");
  console.log(`총 ${snap.size}개 / 백필 ${updated} / 건너뜀(이미 roles 있음) ${skipped} / 무효 ${invalid}`);
  if (changeLog.file) console.log(`변경 전 값: ${changeLog.file} (만든 사람만 읽을 수 있음)`);
  console.log(dryRun ? "dry-run 모드 — 변경 없음." : "완료.");
}

runMigration(main);
