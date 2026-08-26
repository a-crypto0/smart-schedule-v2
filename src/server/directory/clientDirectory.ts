// src/server/directory/clientDirectory.ts
// 대상자 검색용 요약(`directories/clients`)을 원본 쓰기와 **같은 transaction**에서 갱신한다.
//
// ⚠️ 대상자가 요약에 들어오거나 빠질 수 있는 **모든 경로**가 이 함수를 불러야 한다.
// 현재 호출부: /api/clients POST(생성·수정) · DELETE(완전삭제·비활성화).
// 어긋났다면 관리자가 `POST /api/directories/rebuild?force=1`로 원본에서 다시 만든다.
//
// ⚠️ 여기서 `complete` 표시를 쓰면 안 된다 — merge는 문서가 없으면 만들기 때문에,
// 표시까지 찍으면 "한 명만 담긴 조각"이 전체로 위장된다. 표시는 전체 재작성만 찍는다.
import { FieldValue, type Firestore, type Transaction, type WriteBatch } from "@/server/firebase/firestore";
import {
  CLIENT_DIRECTORY_DOC_ID,
  clientDirectoryEntryOf,
} from "@/domain/access/clientDirectory";
import { DIRECTORIES_COLLECTION } from "@/domain/access/workerDirectory";

/**
 * 대상자 한 명의 요약 항목을 반영한다. 요약 대상이 아니면(비활성·삭제) 키를 지운다 —
 * 그래서 비활성화·완전삭제가 검색 결과에서 즉시 빠진다.
 */
export function queueClientDirectoryUpdate(
  writer: Transaction | WriteBatch,
  db: Firestore,
  clientId: string,
  client: Parameters<typeof clientDirectoryEntryOf>[0],
  now: string,
): void {
  const entry = clientDirectoryEntryOf(client);
  (writer as WriteBatch).set(
    db.collection(DIRECTORIES_COLLECTION).doc(CLIENT_DIRECTORY_DOC_ID),
    { entries: { [clientId]: entry ?? FieldValue.delete() }, updatedAt: now },
    { merge: true },
  );
}
