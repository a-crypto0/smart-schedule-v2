// src/server/schedules/clientCachePurge.ts — 대상자 완전 삭제 때 그 대상자의 캐시·게이트·신호를 함께 지운다(설계 D8-06 · 실행 목록 E59 ③)
//
// 왜: 완전 삭제는 근무·할 일·패턴이 하나도 없을 때만 되지만, 지난 근무를 지운 대상자에게는 대상자-월 캐시(`reportCaches/clientMonth-*`)·
// 게이트(`reportSources/schedulesClient-*`)·신호(`scheduleVersions/{id}`)가 남는다. 원본이 사라진 뒤에는 아무도 읽지 않고 지우지도
// 않아 영구로 쌓였다.
// 찾는 법: 캐시는 `clientId` 필드로 조회한다 — 근무가 한 번도 없던 달도 달력을 열면 캐시가 생겨 신호의 달만으로는 다 못 찾는다.
// 게이트는 신호와 같은 계획(`planScheduleCacheBumps`)으로만 오르므로 신호의 `months` 키가 곧 게이트의 달이다.
// 조직 월 게이트(`reportSources/schedules-{YYYY-MM}`)의 대상자 맵 항목은 그대로 둔다 — 조직 게이트이고, 남은 항목은 아무 캐시도 낡게 하지 않는다.
import type { DocumentReference, Firestore, Transaction } from "@/server/firebase/firestore";
import { REPORT_CACHES, REPORT_SOURCES, sourceDocId } from "@/server/cache/reportCacheStore";
import { SCHEDULE_VERSIONS_COLLECTION } from "./scheduleVersions";

const MONTH_KEY = /^\d{4}-\d{2}$/;

/**
 * 지울 문서의 참조 — **읽기만** 한다. 트랜잭션은 읽기를 모두 쓰기보다 먼저 해야 하므로 호출부가 참조 검사와 함께 먼저 부르고,
 * 쓰기 단계에서 `transaction.delete`로 지운다. 없는 문서는 넣지 않는다(쓰기 수 = 실제로 남은 문서 수).
 */
export async function readClientCachePurgeRefs(
  transaction: Transaction,
  db: Firestore,
  clientIds: readonly string[],
): Promise<DocumentReference[]> {
  const signalRefs = clientIds.map((id) => db.collection(SCHEDULE_VERSIONS_COLLECTION).doc(id));
  const [signals, ...cacheSnaps] = await Promise.all([
    transaction.getAll(...signalRefs),
    ...clientIds.map((id) => transaction.get(db.collection(REPORT_CACHES).where("clientId", "==", id))),
  ]);

  const refs: DocumentReference[] = [];
  clientIds.forEach((id, index) => {
    const signal = signals[index];
    if (signal.exists) {
      const months = Object.keys((signal.data()?.months ?? {}) as Record<string, unknown>).filter((key) => MONTH_KEY.test(key));
      months.forEach((month) => refs.push(db.collection(REPORT_SOURCES).doc(sourceDocId("schedulesClient", `${id}-${month}`))));
      refs.push(signalRefs[index]);
    }
    const caches = cacheSnaps[index];
    if (caches.empty) return;
    // 접두어까지 본다 — `clientId` 필드를 실은 다른 모양의 캐시가 생겨도 대상자-월 캐시만 지운다.
    caches.docs
      .filter((doc) => doc.id.startsWith(`clientMonth-${id}-`))
      .forEach((doc) => refs.push(doc.ref));
  });
  return refs;
}
