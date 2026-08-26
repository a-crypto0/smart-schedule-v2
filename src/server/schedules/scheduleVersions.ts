// src/server/schedules/scheduleVersions.ts
// 달력이 실시간으로 받는 "이 대상자의 근무가 바뀌었다" 신호.
//
// 무거운 payload(월 근무)는 서버 집계 캐시로 받고, 여기서는 **가벼운 신호만** 실시간으로
// 흘린다. 그래서 담당 15명을 펼쳐도 실시간 구독은 문서 15건이고, 신호가 오면 그 대상자의
// 월 payload만 다시 받는다(대상자당 4건).
//
// 신호는 **대상자 단위(월 무관)** 다 — rules가 단순해지고 `in` 쿼리 하나로 15명을 덮는다.
// 캐시 유효성 판정은 월 단위여야 하므로 그쪽은 `reportSources/schedulesClient-{id}-{YYYY-MM}`가
// 따로 맡는다(다른 달 저장이 이 달 캐시를 깨지 않게).
import { FieldValue, type Firestore, type Transaction, type WriteBatch } from "@/server/firebase/firestore";

export const SCHEDULE_VERSIONS_COLLECTION = "scheduleVersions";

/**
 * 원본 쓰기와 **같은 transaction**에서 신호를 올린다. 따로 두면 저장은 됐는데 화면이
 * 갱신되지 않는 상태가 생긴다.
 *
 * `clientId`를 필드로 두는 이유는 rules가 문서 id를 파싱하지 않고 담당·팀을 판정하기 위해서다.
 */
export function queueScheduleVersionBumps(
  writer: Transaction | WriteBatch,
  db: Firestore,
  clientIds: Iterable<string>,
  now: string,
): void {
  const unique = [...new Set(clientIds)].filter((id) => id.length > 0);
  for (const clientId of unique) {
    (writer as WriteBatch).set(
      db.collection(SCHEDULE_VERSIONS_COLLECTION).doc(clientId),
      { clientId, version: FieldValue.increment(1), updatedAt: now },
      { merge: true },
    );
  }
}
