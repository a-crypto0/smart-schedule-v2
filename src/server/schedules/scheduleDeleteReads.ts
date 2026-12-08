// src/server/schedules/scheduleDeleteReads.ts
// 근무 삭제(DELETE /api/schedules) 트랜잭션의 **읽기 단계** — 지울 근무·대상자·락과, 삭제가 풀어준 가산을 되돌릴 형제 풀을
// 쓰기 전에 한 번에 읽는다. 라우트에 인라인으로 있던 읽기를 옮겼다(3-3 / B1 3-B, A3-040).
//
// ⚠️ 읽기 **단계**(3-4 3-c · P14 — 단계 안은 함께 보낸다, `readConcurrently`. 바꾸면 `schedules.mutationTrace.test.ts`의 단계 지문이 깨진다):
//   ① 지울 근무 → ② 대상자(staff 담당) · 날짜·연간 락 → ③ (활동지원·자부담을 지울 때만) 형제(근무자 축 청크) · 공휴일 색인
//   (조각이면 날짜별 원본이 한 단계 뒤). 락은 형제 조회보다 먼저 끝난다 — 저장과 같은 이유(`scheduleSaveReads.ts` 머리).
// 읽는 것은 직렬로 읽던 때와 같고, 실패하면 직렬로 읽던 순서(지울 근무 → 대상자 → 락 → 형제 → 공휴일)의 첫 오류를 던진다.
import type { DocumentReference, Firestore, Transaction } from "@/server/firebase/firestore";
import { shiftDate } from "@/domain/shared/dateHelpers";
import { chunkForInQuery } from "@/domain/shared/inQueryChunk";
import {
  collectTypeAGroupKeys,
  collectTypeAWorkerIds,
  typeASiblingDates,
} from "@/domain/schedule/typeABonusAllocation";
import { isTypeABonusService } from "@/domain/service/serviceRegistry";
import type { Client, Schedule } from "@/types";
import {
  acquireMutationLocks,
  collectScheduleLockIds,
  mapScheduleDoc,
  readConcurrently,
  readHolidaySet,
} from "@/server/schedules/scheduleTransaction";
import { assertScheduleBatchDateSpan } from "@/server/schedules/scheduleRequestGuards";

/** 삭제가 풀어준 가산 캡 그룹과, 그 그룹을 다시 배분할 풀(지운 근무를 뺀 형제)·공휴일. */
interface DeletedTypeAGroups {
  groupKeys: Set<string>;
  pool: Schedule[];
  holidaySet: Set<string>;
}

export interface ScheduleDeleteReads {
  /** 지울 근무의 ref — `schedules`와 같은 순서 */
  refs: DocumentReference[];
  schedules: Schedule[];
  /** 지울 근무의 대상자(문서가 있는 것만) — staff 판정(담당 밖·없는 대상자는 `unassigned-client`, 지운 담당 대상자는 `client-not-found`) */
  clients: Map<string, Client>;
  lockRefs: DocumentReference[];
  /** 활동지원·자부담을 지우지 않으면 null — 형제를 읽지 않는다 */
  typeA: DeletedTypeAGroups | null;
}

/**
 * 활동지원·자부담 삭제 시 같은 근무자·같은 날짜의 남은 근무에 가산 일 4h 한도를 재배분할 재료
 * (예: 활동지원 삭제로 자부담 가산이 잔여 한도만큼 되살아남). 가산 서비스를 지우지 않으면 아무것도 읽지 않는다.
 */
async function readDeletedTypeAGroups(
  transaction: Transaction,
  db: Firestore,
  schedules: Schedule[],
  deletedIds: Set<string>,
): Promise<DeletedTypeAGroups | null> {
  // 삭제된 활동지원·자부담 근무가 풀어준 가산 캡 그룹(splitBonusAtMidnight 자정 넘김은 익일까지).
  const groupKeys = collectTypeAGroupKeys(schedules);
  if (groupKeys.size === 0) return null;
  // 시작일 ±2일까지 읽어 자정 분할 형제와 **그 형제가 속한 다음 그룹의 구성원**까지
  // 포함한다. 저장 경로와 같은 상수를 쓴다 — 예전에는 여기만 ±1이라, 삭제 재배분이
  // 불완전한 집합으로 계산한 부풀린 가산을 형제 문서에 그대로 저장했다.
  const groupDates = typeASiblingDates(
    schedules
      .filter((schedule) => isTypeABonusService(schedule.service))
      .map((schedule) => schedule.date),
  );
  // 가산 캡 그룹 키가 `근무자|날짜`라 형제는 반드시 이 근무자들 안에 있다 →
  // 날짜 범위만으로 조직 전체를 읽지 않고 근무자 축으로 좁힌다(POST 경로와 같은 원칙).
  // 청크 조회와 공휴일은 서로 기대지 않아 함께 보낸다 — 결과는 청크 순으로 모은다(직렬로 읽던 때와 같은 풀 순서).
  // 자정 넘김 세그먼트가 그룹 마지막 날의 익일까지 걸칠 수 있으므로 +1일 공휴일도 읽는다.
  const [chunkSnaps, holidaySet] = await readConcurrently([
    readConcurrently(chunkForInQuery(collectTypeAWorkerIds(schedules)).map((chunk) => transaction.get(
      db.collection("schedules")
        .where("workerId", "in", chunk)
        .where("date", ">=", groupDates[0])
        .where("date", "<=", groupDates.at(-1)!),
    ))),
    readHolidaySet(transaction, db, groupDates.flatMap((date) => [date, shiftDate(date, 1)])),
  ] as const);
  const groupDocs = new Map<string, Schedule>();
  for (const snap of chunkSnaps) snap.docs.forEach((doc) => groupDocs.set(doc.id, mapScheduleDoc(doc)));
  return {
    groupKeys,
    // 계산에는 읽어온 풀 전체(지운 근무 제외)를 — 기록 대상(관여 그룹의 구성원)은 재배분 함수가 고른다.
    pool: [...groupDocs.values()].filter((schedule) => !deletedIds.has(schedule.id)),
    holidaySet,
  };
}

/** 지울 근무의 대상자(문서가 있는 것만) — staff 담당 판정. */
async function readDeletedClients(transaction: Transaction, db: Firestore, schedules: Schedule[]): Promise<Map<string, Client>> {
  const clientIds = new Set(schedules.map((schedule) => schedule.clientId));
  const clientSnaps = clientIds.size
    ? await transaction.getAll(...[...clientIds].map((id) => db.collection("clients").doc(id)))
    : [];
  return new Map(clientSnaps
    .filter((snap) => snap.exists)
    .map((snap) => [snap.id, { id: snap.id, ...snap.data() } as Client]));
}

/** 삭제 트랜잭션의 읽기 전부(단계는 파일 머리). 지울 근무가 하나라도 없으면 `schedule-not-found`(아무것도 지우지 않는다). */
export async function readScheduleDeleteContext(
  transaction: Transaction,
  db: Firestore,
  ids: string[],
): Promise<ScheduleDeleteReads> {
  // ① 지울 근무.
  const refs = ids.map((id) => db.collection("schedules").doc(id));
  const snaps = await transaction.getAll(...refs);
  if (snaps.some((snap) => !snap.exists)) throw new Error("schedule-not-found");
  const schedules = snaps.map(mapScheduleDoc);
  assertScheduleBatchDateSpan(schedules);

  // ② 대상자와 락을 함께 — ⚠️ 락은 ③(형제 조회)보다 먼저 끝나야 한다(락을 쥔 뒤에 읽은 형제만 같은 날짜의 다른 저장과 줄을 선다).
  const [clients, lockRefs] = await readConcurrently([
    readDeletedClients(transaction, db, schedules),
    acquireMutationLocks(transaction, db, collectScheduleLockIds(schedules)),
  ] as const);
  // ③ 형제·공휴일.
  const typeA = await readDeletedTypeAGroups(transaction, db, schedules, new Set(ids));
  return { refs, schedules, clients, lockRefs, typeA };
}
