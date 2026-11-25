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
//         .../active(활성 토글) · .../approval(승인·거절).
// 부르지 않는 곳과 이유:
//   - signup — 가입 직후는 항상 승인 대기(isActive=false)라 디렉터리 대상이 될 수 없다.
//     실제로 들어오는 시점은 승인(approval)이다.
//   - setup — 부트스트랩 관리자(roles=["admin"])라 worker/coach 디렉터리와 무관하다.
//   - account/password · admin/reset-password — mustChangePassword만 바꾼다(투영에 없는 필드).
import { FieldValue, type Firestore, type MergeSetWriter } from "@/server/firebase/firestore";
import { directoryEntryMergePayload } from "@/server/directory/entryMerge";
import {
  DIRECTORIES_COLLECTION,
  WORKER_DIRECTORY_DOC_ID,
  WORKER_DIRECTORY_OPTIONAL_FIELDS,
  workerDirectoryEntryOf,
} from "@/domain/access/workerDirectory";

/**
 * 사용자 한 명의 디렉터리 항목을 반영한다. 디렉터리 대상이 아니면(비활성·역할 없음·삭제)
 * 키를 지운다 — 그래서 계정 삭제·비활성화가 목록에서 즉시 빠진다.
 *
 * `merge: true`라 문서를 미리 읽지 않아도 되고 없으면 만들어진다. 전체 재작성이 아니라
 * 그 uid 키만 병합하므로 사용자 수와 무관하게 **쓰기 1건**이다.
 *
 * ⚠️ **여기서 `complete` 표시를 쓰면 안 된다.** merge는 문서가 없으면 만들기 때문에,
 * 여기서 표시까지 찍으면 "한 명만 담긴 조각"이 전체로 위장되어 근무 모달의 지원인력 목록이
 * 빈다. 표시는 원본 users 전체를 읽는 `rebuildDerivedDocs`만 찍는다.
 *
 * ⚠️ 항목은 `directoryEntryMergePayload`를 거쳐 쓴다 — merge는 맵을 깊게 병합하므로
 * 비운 선택 필드(메모·소속)를 명시적으로 지우지 않으면 요약에 옛 값이 남는다.
 */
export function queueWorkerDirectoryUpdate(
  batch: MergeSetWriter,
  db: Firestore,
  uid: string,
  user: Parameters<typeof workerDirectoryEntryOf>[0],
  now: string,
): void {
  const entry = workerDirectoryEntryOf(user);
  batch.set(
    db.collection(DIRECTORIES_COLLECTION).doc(WORKER_DIRECTORY_DOC_ID),
    {
      entries: {
        [uid]: entry
          ? directoryEntryMergePayload(entry, WORKER_DIRECTORY_OPTIONAL_FIELDS)
          : FieldValue.delete(),
      },
      updatedAt: now,
    },
    { merge: true },
  );
}
