// src/server/directory/workerDirectory.ts
// 인력 디렉터리 요약 문서(`directories/workers`)를 users 쓰기와 **같은 batch**에서 갱신한다.
//
// 달력·대시보드·설정이 활성 지원인력/주거코치 목록을 users에서 낱개로 읽던 것(≈150건)을
// 문서 1건으로 접기 위한 파생본이다. 원본과 한 커밋에 묶여 있어 따로 어긋나지 않는다.
//
// ⚠️ 사용자가 디렉터리에 **들어오거나 빠질 수 있는 모든 경로**가 이 함수를 불러야 한다.
// 하나라도 빠지면 디렉터리가 조용히 낡는다 — 폴백은 문서가 없거나 조각일 때 동작하지
// "완전한데 낡은" 것은 잡지 못한다. 어긋났다면 관리자가 `POST /api/directories/rebuild?force=1`로
// 원본에서 다시 만든다.
//
// 호출부: admin/accounts(생성) · admin/users/[uid](이름·역할·소속·메모) ·
//         .../active(활성 토글) · .../approval(승인·거절) · 운영 스크립트 `scripts/migrate-roles.ts`(roles 백필 — 사용자 쓰기와 같은 배치, 설계 D2-02).
// 부르지 않는 곳과 이유:
//   - signup — 가입 직후는 항상 승인 대기(isActive=false)라 디렉터리 대상이 될 수 없다.
//     실제로 들어오는 시점은 승인(approval)이다.
//   - setup — 부트스트랩 관리자(roles=["admin"])라 worker/coach 디렉터리와 무관하다.
//   - account/password · admin/reset-password — mustChangePassword만 바꾼다(투영에 없는 필드).
import { FieldValue, type Firestore, type MergeSetWriter } from "@/server/firebase/firestore";
import { directoryEntryMergePayload } from "@/server/directory/entryMerge";
import { queueReportSourceBumps } from "@/server/cache/reportCache";
import {
  DIRECTORIES_COLLECTION,
  WORKER_DIRECTORY_DOC_ID,
  WORKER_DIRECTORY_OPTIONAL_FIELDS,
  workerDirectoryEntryOf,
} from "@/domain/access/workerDirectory";

/**
 * 사용자 한 명의 디렉터리 항목을 반영한다. 디렉터리 대상이 아니면(비활성·역할 없음·삭제)
 * 키를 지운다 — 그래서 계정 삭제·비활성화가 목록에서 즉시 빠진다. 그 uid 키만 병합하므로 **쓰기 1건**이다.
 *
 * ⚠️ 여기서 `complete` 표시를 찍지 않는다 — 한 명만 담긴 조각이 전체로 보여 근무 창의 지원인력 목록이 빈다.
 *    정본: `src/server/directory/rebuildDerivedDocs.ts` 머리 주석.
 * ⚠️ 항목은 `directoryEntryMergePayload`로 쓴다 — 비운 메모·소속을 지운다(정본: `src/server/directory/entryMerge.ts`).
 */
export function queueWorkerDirectoryUpdate(
  batch: MergeSetWriter,
  db: Firestore,
  uid: string,
  user: Parameters<typeof workerDirectoryEntryOf>[0],
  now: string,
): void {
  queueWorkerDirectoryUpdates(batch, db, [{ uid, user }], now);
}

/** 여러 사람의 항목을 병합 한 번으로 — 같은 문서에 여러 번 쓰지 않는다(쓰기 1건). 운영 스크립트가 사용자 쓰기 묶음마다 쓴다. */
export function queueWorkerDirectoryUpdates(
  batch: MergeSetWriter,
  db: Firestore,
  users: ReadonlyArray<{ uid: string; user: Parameters<typeof workerDirectoryEntryOf>[0] }>,
  now: string,
): void {
  if (users.length === 0) return;
  const entries = Object.fromEntries(users.map(({ uid, user }) => {
    const entry = workerDirectoryEntryOf(user);
    return [uid, entry ? directoryEntryMergePayload(entry, WORKER_DIRECTORY_OPTIONAL_FIELDS) : FieldValue.delete()];
  }));
  batch.set(
    db.collection(DIRECTORIES_COLLECTION).doc(WORKER_DIRECTORY_DOC_ID),
    { entries, updatedAt: now },
    { merge: true },
  );
}

/**
 * 급여·자부담 명세는 인력·코치를 이 디렉터리의 현재 이름으로 보인다(설계 D3-04 — `src/server/cache/reportCache.ts`). 항목의 이름이
 * 바뀌거나 항목이 생기거나 빠지면(개명·사용 중지·다시 켜기·역할 변경) 명세 캐시의 `workerNames` 게이트를 원본 쓰기와 같은 batch에서
 * 올린다 — 쓰기 1건, 이름이 그대로면 0건. 새 계정(생성·가입 승인)은 지난 기록이 없어 부르지 않는다.
 */
export function queueWorkerNameGateBump(
  batch: MergeSetWriter,
  db: Firestore,
  before: Parameters<typeof workerDirectoryEntryOf>[0],
  after: Parameters<typeof workerDirectoryEntryOf>[0],
  now: string,
): void {
  if ((workerDirectoryEntryOf(before)?.name ?? null) === (workerDirectoryEntryOf(after)?.name ?? null)) return;
  queueReportSourceBumps(batch, db, "workerNames", ["all"], now);
}
