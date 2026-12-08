// src/server/directory/knownWorkerIds.ts
// 조회 쿼리로 받은 인력 id 중 **인력 디렉터리에 있는 사람**(활성 지원인력·주거코치)만 남긴다.
//
// 왜 필요한가: 인력 월 캐시(`getOrComputeWorkerMonthSchedules`)는 미스가 나면 결과가 비어 있어도
// `reportCaches/workerMonth-{id}-{YYYY-MM}`를 쓴다. 받은 id를 그대로 넘기면 지어낸 id마다 캐시
// 문서가 하나씩 생긴다(B5-006). 화면이 고르는 인력은 늘 디렉터리 안(`subscribeWorkers`)이라
// 같은 정의로 거르면 정상 사용은 그대로다. 이 캐시를 쓰는 조회 경로(by-workers·worker-summary)가
// 모두 이것을 거친다 — 한 곳만 거르면 다른 경로로 같은 문서를 만들 수 있다.
//
// 비용: 디렉터리 문서 1건. 디렉터리가 조각이거나 없으면 users를 고른 인원만큼(최대 30건) 읽고
// 같은 술어(`workerDirectoryEntryOf`)로 판정한다. 인력당 캐시 4건에 비하면 작다.
import type { Firestore } from "@/server/firebase/firestore";
import {
  DIRECTORIES_COLLECTION,
  WORKER_DIRECTORY_DOC_ID,
  isCompleteWorkerDirectory,
  workerDirectoryEntryOf,
} from "@/domain/access/workerDirectory";

/** `requested` 중 디렉터리에 있는 id만, 받은 순서대로. 형식 검증(`isValidEntityId`)은 부르는 쪽이 먼저 한다. */
export async function knownWorkerIds(db: Firestore, requested: string[]): Promise<string[]> {
  if (requested.length === 0) return [];
  const directory = (await db.collection(DIRECTORIES_COLLECTION).doc(WORKER_DIRECTORY_DOC_ID).get()).data();
  if (isCompleteWorkerDirectory(directory)) {
    const entries = (directory?.entries ?? {}) as Record<string, unknown>;
    return requested.filter((id) => Object.hasOwn(entries, id));
  }
  const snaps = await db.getAll(...requested.map((id) => db.collection("users").doc(id)));
  const known = new Set(snaps.filter((snap) => workerDirectoryEntryOf(snap.data()) !== null).map((snap) => snap.id));
  return requested.filter((id) => known.has(id));
}
