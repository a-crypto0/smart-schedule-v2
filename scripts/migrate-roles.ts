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
 * 자격증명은 서버 API와 동일한 환경변수를 쓴다(scripts/lib/firebaseAdmin.ts).
 *
 * 사용:
 *   npm run migrate:roles -- --dry-run   # 변경 없이 미리보기
 *   npm run migrate:roles                # 실제 백필 수행
 *
 * 중요: 새 Firestore 규칙(users.list가 roles를 요구)을 배포하기 "전에" 실행할 것.
 */
import { ALL_ROLES, getUserRoles } from "@/domain/access/roles";
import { getMigrationDb } from "./lib/firebaseAdmin";
import { parseDryRun, runMigration } from "./lib/migrationRunner";

function hasValidRolesArray(value: unknown): boolean {
  return Array.isArray(value)
    && value.length > 0
    && value.every((role) => (ALL_ROLES as readonly unknown[]).includes(role));
}

async function main(): Promise<void> {
  const dryRun = parseDryRun();
  const db = getMigrationDb();

  const snap = await db.collection("users").get();
  let updated = 0;
  let skipped = 0;
  let invalid = 0;

  const writer = db.bulkWriter();
  snap.forEach((docSnap) => {
    const data = docSnap.data();
    if (hasValidRolesArray(data.roles)) {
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
    if (!dryRun) {
      writer.set(docSnap.ref, { roles }, { merge: true });
    }
  });

  if (!dryRun) await writer.close();

  console.log("");
  console.log(`총 ${snap.size}개 / 백필 ${updated} / 건너뜀(이미 roles 있음) ${skipped} / 무효 ${invalid}`);
  console.log(dryRun ? "dry-run 모드 — 변경 없음." : "완료.");
}

runMigration(main);
