// src/server/schedules/scheduleVersions.ts
// 달력이 실시간으로 받는 "이 대상자의 근무가 바뀌었다" 신호.
//
// 무거운 payload(월 근무)는 서버 집계 캐시로 받고, 여기서는 **가벼운 신호만** 실시간으로
// 흘린다. 그래서 담당 15명을 펼쳐도 실시간 구독은 문서 15건이고, 신호가 오면 **그 대상자의
// 그 달**만 다시 받는다(브라우저 캐시 `services/client-month-cache.ts`와 함께).
//
// 신호 문서는 **대상자 단위**다 — rules가 단순해지고 `in` 쿼리 하나로 15명을 덮는다.
// 그 안에 월별 카운터(`months`)를 함께 실어, 브라우저가 "어느 달이 바뀌었는지"까지 알고
// 그 달을 보고 있을 때만 다시 받는다. 서버 캐시 유효성은 여전히
// `reportSources/schedulesClient-{id}-{YYYY-MM}`가 맡는다(같은 월 키 규칙).
import { FieldValue, type Firestore, type Transaction, type WriteBatch } from "@/server/firebase/firestore";

export const SCHEDULE_VERSIONS_COLLECTION = "scheduleVersions";

/**
 * 원본 쓰기와 **같은 transaction**에서 신호를 올린다. 따로 두면 저장은 됐는데 화면이
 * 갱신되지 않는 상태가 생긴다.
 *
 * `clientId`를 필드로 두는 이유는 rules가 문서 id를 파싱하지 않고 담당·팀을 판정하기 위해서다.
 *
 * 문서 모양(`domain/schedule/clientMonthSignal.ts`가 읽는다):
 * - `version` — 대상자 단위 카운터(종전 그대로).
 * - `months.{YYYY-MM}` — 그 달 근무가 바뀐 횟수. 키는 서버 게이트(`clientMonthSourceKeys`)와 같은
 *   **근무 시작일의 월**이다. 브라우저는 이 값으로 "이 달 화면이 낡았는지"를 판정해 다른 달
 *   저장에는 아무 요청도 내지 않는다.
 * - `trackedVersion` — `months`를 함께 올린 횟수. `version − trackedVersion`이 늘었다면 월을 모르는
 *   변경(배포 전환 중 옛 코드의 저장 등)이므로 브라우저가 무조건 다시 받는다 — 월 정보 누락이
 *   낡은 화면으로 이어지지 않게 하는 안전장치다.
 */
export function queueScheduleVersionBumps(
  writer: Transaction | WriteBatch,
  db: Firestore,
  entries: Iterable<{ clientId?: string | null; date?: string | null }>,
  now: string,
): void {
  const monthsByClient = new Map<string, Set<string>>();
  for (const entry of entries) {
    if (!entry.clientId) continue;
    const months = monthsByClient.get(entry.clientId) ?? new Set<string>();
    if (typeof entry.date === "string" && entry.date.length >= 7) months.add(entry.date.slice(0, 7));
    monthsByClient.set(entry.clientId, months);
  }
  for (const [clientId, months] of monthsByClient) {
    const tracked = months.size > 0;
    (writer as WriteBatch).set(
      db.collection(SCHEDULE_VERSIONS_COLLECTION).doc(clientId),
      {
        clientId,
        version: FieldValue.increment(1),
        ...(tracked && {
          trackedVersion: FieldValue.increment(1),
          months: Object.fromEntries([...months].map((month) => [month, FieldValue.increment(1)])),
        }),
        updatedAt: now,
      },
      { merge: true },
    );
  }
}
