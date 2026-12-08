// src/server/directory/knownClientIds.ts
// 조회 쿼리로 받은 대상자 id 중 **활성 대상자**만 남긴다 — 관리자 경로용(A3-009).
//
// 왜 필요한가: 대상자 월 캐시(`getOrComputeClientMonthSchedules`)는 미스가 나면 결과가 비어 있어도
// `reportCaches/clientMonth-{id}-{YYYY-MM}`를 쓴다. 사회복지사·주거코치 경로는 인가하면서 원본 `clients`를
// 읽어 활성 대상자만 남기지만, 관리자는 전체 권한이라 아무것도 읽지 않아 지어낸 id마다 캐시 문서가 생겼다.
// 화면이 고르는 대상자는 늘 활성 대상자 목록 안이라(`subscribeClients`) 같은 범위로 거르면 정상 사용은 그대로다
// — 다른 역할의 경로(`isActive == true`, B5-012)와도 범위가 같아진다.
//
// 비용: 검색용 요약 `directories/clients` 1건(대상자 수와 무관). 요약이 조각이거나 없으면 원본을 고른 수만큼
// (최대 30건) 읽고 같은 술어(`clientDirectoryEntryOf` — 활성만)로 판정한다. 대상자당 캐시 4건에 비하면 작다.
// ⚠️ 이 요약은 **권한 판정에 쓰지 않는다**(배정 해제가 늦게 반영될 수 있다) — 여기서는 관리자의 "있는 대상자인가"만 본다.
import type { Firestore } from "@/server/firebase/firestore";
import {
  CLIENT_DIRECTORY_DOC_ID,
  clientDirectoryEntryOf,
  isCompleteClientDirectory,
} from "@/domain/access/clientDirectory";
import { DIRECTORIES_COLLECTION } from "@/domain/access/workerDirectory";

/** `requested` 중 활성 대상자 id만, 받은 순서대로. 형식 검증(`isValidEntityId`)은 부르는 쪽이 먼저 한다. */
export async function knownClientIds(db: Firestore, requested: string[]): Promise<string[]> {
  if (requested.length === 0) return [];
  const directory = (await db.collection(DIRECTORIES_COLLECTION).doc(CLIENT_DIRECTORY_DOC_ID).get()).data();
  if (isCompleteClientDirectory(directory)) {
    const entries = (directory?.entries ?? {}) as Record<string, unknown>;
    return requested.filter((id) => Object.hasOwn(entries, id));
  }
  const snaps = await db.getAll(...requested.map((id) => db.collection("clients").doc(id)));
  const known = new Set(snaps.filter((snap) => clientDirectoryEntryOf(snap.data()) !== null).map((snap) => snap.id));
  return requested.filter((id) => known.has(id));
}
