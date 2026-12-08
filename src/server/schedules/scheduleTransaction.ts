// src/server/schedules/scheduleTransaction.ts
// /api/schedules 트랜잭션이 쓰는 읽기·쓰기 조각.
//
// ⚠️ Firestore 트랜잭션은 **모든 읽기가 모든 쓰기보다 앞서야** 한다. 여기 있는 함수는
// 이름으로 그 순서를 드러낸다 — `read*`/`acquire*`는 쓰기 전에만, `apply*`는 읽기가 끝난
// 뒤에만 호출한다. POST와 DELETE가 같은 조각을 쓰던 것을 한 곳으로 모았다. 날짜 락(`collectDateLockIds`·
// `acquireMutationLocks`·`releaseMutationLocks`)은 주거코치 근무 라우트도 같은 것을 쓴다.
// 서로 기대지 않는 읽기는 `readConcurrently`로 함께 보낸다(3-4 3-c · P14) — `in` 청크 조회도 청크끼리 함께 나간다.
import { FieldValue, type DocumentData, type DocumentReference, type Firestore, type Transaction } from "@/server/firebase/firestore";
import { buildScheduleAuditLog } from "@/domain/audit/auditLog";
import type { TimeSlot } from "@/domain/schedule/overlap";
import { dayTypeOf } from "@/domain/coach/houseCoachValidation";
import { coachWeeksToLock } from "@/domain/coach/houseCoachWriteCost";
import { chunkForInQuery } from "@/domain/shared/inQueryChunk";
import { occupiedDates } from "@/domain/shared/dateHelpers";
import { scheduleAttributedYears } from "@/domain/schedule/careCoachLimit";
import {
  HOLIDAY_INDEX_COLLECTION,
  holidayIndexYearIdOfDate,
  isCompleteHolidayIndex,
} from "@/domain/shared/holidayIndex";
import type { AuditActor } from "@/domain/audit/auditLog";
import type { HouseCoachDayType, Schedule } from "@/types";
import { hasAnnualLimit } from "@/domain/service/serviceRegistry";

export function mapScheduleDoc(doc: { id: string; data(): DocumentData | undefined }): Schedule {
  return { id: doc.id, ...doc.data() } as Schedule;
}

/**
 * 날짜 락 id(`date-YYYY-MM-DD`, 자정 넘김이면 익일까지) — 근무(`/api/schedules`)와 주거코치 근무(`/api/house-coach-shifts`)가
 * **같은 락**을 잡는다. 겸직 이중배정 검사는 상대 컬렉션 쿼리에 기대므로, 공유 락이 없으면 두 컬렉션에 동시에
 * 커밋되는 새 문서를 서로 보지 못하는 틈이 생긴다. 주거코치 라우트가 이 식을 인라인으로 복제하던 것을 모았다(A3-040).
 */
export function collectDateLockIds(items: Array<{ date: string; isOvernightEnd?: boolean }>): string[] {
  const lockIds = new Set<string>();
  for (const item of items) occupiedDates(item).forEach((date) => lockIds.add(`date-${date}`));
  return [...lockIds];
}

/**
 * 주거코치 주 락 id(`coachWeek-{월요일}-{coachId}`) — 저장할 근무의 (코치·주)마다 1건(범위는 `coachWeeksToLock` — 서버와 쓰기 수가 같은 식을 쓴다).
 * 같은 코치·같은 주의 다른 날을 동시에 저장하면 날짜 락이 달라 둘 다 주 52시간 검사를 통과했다(E39 ⑤). 날짜 락과 한 번에 읽는다.
 */
export function collectCoachWeekLockIds(saves: Parameters<typeof coachWeeksToLock>[0]): string[] {
  return coachWeeksToLock(saves).map((key) => `coachWeek-${key}`);
}

/**
 * 근무 변경이 직렬화돼야 하는 락 문서 id.
 *
 * 같은 날짜(자정 넘김이면 익일까지)를 만지는 변경끼리(`collectDateLockIds`), 그리고 돌봄코치는 연간 한도를 공유하는
 * (연도·대상자)끼리 직렬화한다. 저장(POST)은 저장할 항목과 기존 문서를 모두 넣어 호출하고
 * (수정으로 날짜가 바뀌면 양쪽 날짜를 잠가야 한다), 삭제(DELETE)는 삭제 대상만 넣는다.
 * 서버만 쓰는 규칙이라 `domain/schedule/scheduleMutation.ts`에서 락을 잡는 함수 옆으로 옮겼다(B1-004).
 */
export function collectScheduleLockIds(
  schedules: Array<Pick<Schedule, "date" | "isOvernightEnd" | "service" | "clientId">>,
): string[] {
  const lockIds = new Set<string>();
  for (const schedule of schedules) {
    collectDateLockIds([schedule]).forEach((id) => lockIds.add(id));
    if (hasAnnualLimit(schedule.service)) {
      scheduleAttributedYears(schedule).forEach((year) => lockIds.add(`annual-${year}-${schedule.clientId}`));
    }
  }
  return [...lockIds];
}

/**
 * 락 문서를 읽어 이 트랜잭션을 같은 날짜·연도를 만지는 다른 트랜잭션과 직렬화한다.
 * 읽기만 하고 반환된 ref는 쓰기 단계에서 delete한다(releaseMutationLocks).
 */
export async function acquireMutationLocks(
  transaction: Transaction,
  db: Firestore,
  lockIds: string[],
): Promise<DocumentReference[]> {
  const lockRefs = lockIds.map((id) => db.collection("scheduleMutationLocks").doc(id));
  if (lockRefs.length) await transaction.getAll(...lockRefs);
  return lockRefs;
}

/**
 * 락 해제 — set(merge)이 아니라 delete로 같은 직렬화 효과를 내면서 락 문서가 무한히
 * 쌓이지 않게 한다. 같은 ref를 읽은 다른 트랜잭션은 이 쓰기 때문에 재시도된다.
 */
export function releaseMutationLocks(transaction: Transaction, lockRefs: DocumentReference[]): void {
  lockRefs.forEach((ref) => transaction.delete(ref));
}

/** 에뮬레이터가 경합으로 닫은 트랜잭션의 다음 요청에 돌려주는 문구(gRPC 3 INVALID_ARGUMENT). */
const EMULATOR_CLOSED_TRANSACTION = /Transaction is invalid or closed/;
/** gRPC `ABORTED` — SDK가 다시 도는 코드. */
const GRPC_ABORTED = 10;

/**
 * 트랜잭션 함수를 감싸, 에뮬레이터가 경합으로 닫은 트랜잭션을 운영처럼 **다시 돌게** 한다.
 *
 * 운영 Firestore는 경합에서 진 트랜잭션에 ABORTED나 `transaction has expired`(INVALID_ARGUMENT)를 내고 SDK가 둘 다 재시도한다.
 * 에뮬레이터는 같은 경우 `3 INVALID_ARGUMENT: Transaction is invalid or closed.`를 내는데, 이 문구는 SDK 재시도 목록
 * (`@google-cloud/firestore` transaction.js의 `isRetryableTransactionError`)에 없어 그대로 500이 됐다 — 같은 근무를 동시에 두 번
 * 지울 때 진 쪽(`tests/integration/scheduleSaveBranches.route.test.ts`, CI에서 가끔). 그 오류만 ABORTED로 바꿔 던진다 —
 * 재시도를 다 쓰면 다른 경합과 같은 409 `schedule-busy`(`server/http/scheduleMutationErrorStatus.ts`). 다른 오류는 그대로 던진다.
 */
export function retryClosedTransaction<T, Tx>(fn: (transaction: Tx) => Promise<T>): (transaction: Tx) => Promise<T> {
  return async (transaction) => {
    try {
      return await fn(transaction);
    } catch (error) {
      throw asRetryableClosedTransaction(error);
    }
  };
}

/** 에뮬레이터의 '닫힌 트랜잭션' 오류면 ABORTED 코드를 단 새 오류로, 아니면 받은 그대로 돌려준다. */
export function asRetryableClosedTransaction(error: unknown): unknown {
  if (!(error instanceof Error) || (error as { code?: unknown }).code !== 3) return error;
  if (!EMULATOR_CLOSED_TRANSACTION.test(error.message)) return error;
  return Object.assign(new Error(`10 ABORTED: ${error.message}`, { cause: error }), { code: GRPC_ABORTED });
}

/**
 * 서로 기대지 않는 트랜잭션 읽기를 **함께** 보낸다(3-4 3-c · B4 P14 · A3-036) — 직렬로 읽으면 왕복이 읽기 수만큼 쌓여 트랜잭션이 길어지고,
 * 그동안 날짜 락을 쥔다(같은 날짜의 다른 저장이 기다리거나 재시도된다). 결과는 넘긴 순서 그대로다.
 *
 * 하나라도 실패하면 **모두 끝나기를 기다린 뒤** 넘긴 순서에서 첫 실패를 던진다 — 직렬로 읽던 때 먼저 읽던 쪽의 오류와 같다.
 * 먼저 도착한 오류를 던지면(`Promise.all`) SDK의 재시도 판단(ABORTED면 다시 돈다)이 도착 순서에 달리고, 끝나지 않은 읽기를 남긴 채
 * 트랜잭션이 롤백된다.
 * ⚠️ 넘기는 읽기끼리 결과를 기대면 안 된다. 락처럼 **먼저 끝나야 하는** 읽기는 한 단계 앞에서 기다린다(`readScheduleSaveContext`).
 */
export async function readConcurrently<T extends readonly unknown[]>(
  reads: { readonly [K in keyof T]: Promise<T[K]> },
): Promise<T> {
  const settled = await Promise.allSettled(reads as readonly Promise<unknown>[]);
  const failure = settled.find((result): result is PromiseRejectedResult => result.status === "rejected");
  if (failure) throw failure.reason;
  return settled.map((result) => (result as PromiseFulfilledResult<unknown>).value) as unknown as T;
}

/**
 * 충돌 검사·한도·가산 재배분에 필요한 근무를 읽는다.
 *
 * 세 판정 모두 "같은 근무자" 또는 "같은 대상자" 안에서만 성립하므로 조직 전체가 아니라
 * 이번 변경에 관련된 축으로만 읽는다(결과는 같고 읽기량만 줄어든다).
 * 근무자 축·대상자 축의 청크 조회를 함께 보내고 결과는 그 순서(근무자 축 → 대상자 축, 청크 순)로 모은다 — 견줄 근무의 순서가
 * 직렬로 읽던 때와 같다(판정은 처음 걸린 근무를 알린다).
 */
export async function readScopedSchedules(
  transaction: Transaction,
  db: Firestore,
  scope: { workerIds: string[]; clientIds: string[]; minDate: string; maxDate: string },
): Promise<Map<string, Schedule>> {
  const query = (field: "workerId" | "clientId", chunk: string[]) => transaction.get(
    db.collection("schedules")
      .where(field, "in", chunk)
      .where("date", ">=", scope.minDate).where("date", "<=", scope.maxDate),
  );
  const snaps = await readConcurrently([
    ...chunkForInQuery(scope.workerIds).map((chunk) => query("workerId", chunk)),
    ...chunkForInQuery(scope.clientIds).map((chunk) => query("clientId", chunk)),
  ]);
  const found = new Map<string, Schedule>();
  for (const snap of snaps) snap.docs.forEach((doc) => found.set(doc.id, mapScheduleDoc(doc)));
  return found;
}

/**
 * 겸직(주거코치 + 지원인력) 이중배정 검사용 슬롯.
 *
 * 주휴·연차·교육 마커는 시간 없는 하루 기록이라 startTime/endTime이 "00:00"으로 저장된다.
 * 이를 겹침 슬롯으로 만들면 그날 자정을 지나는 근무가 "00:00~00:00과 겹침"으로 거부되므로
 * 실제 근무(work)만 검사한다 — /api/house-coach-shifts 쪽 겹침 검사와 같은 기준이다.
 */
export async function readCoachShiftSlots(
  transaction: Transaction,
  db: Firestore,
  coachIds: string[],
  minDate: string,
  maxDate: string,
): Promise<TimeSlot[]> {
  const snaps = await readConcurrently(chunkForInQuery(coachIds).map((chunk) => transaction.get(
    db.collection("houseCoachShifts")
      .where("coachId", "in", chunk)
      .where("date", ">=", minDate).where("date", "<=", maxDate),
  )));
  const docs = new Map<string, DocumentData>();
  for (const snap of snaps) snap.docs.forEach((doc) => docs.set(doc.id, doc.data()));
  return [...docs]
    .filter(([, data]) => dayTypeOf(data as { dayType?: HouseCoachDayType }) === "work")
    .map(([docId, data]) => ({
      date: data.date,
      startTime: data.startTime,
      endTime: data.endTime,
      isOvernightEnd: data.isOvernightEnd ?? false,
      workerId: data.coachId,
      clientId: "house-coach",
      id: `coach:${docId}`,
    }));
}

/**
 * 공휴일 조회 — 주어진 날짜 중 공휴일인 것만 담긴 Set.
 *
 * 연 단위 색인(`holidayIndex/{YYYY}`) 1~2건으로 읽는다. 예전에는 날짜마다 `holidays/{date}`를
 * 읽어(없는 문서도 1회씩 과금) 단건 저장이 6건, 150건 일괄 저장 청크가 ≈35건이었다.
 * 색인은 원본과 같은 batch에서 갱신되므로 transaction 안에서 읽으면 공휴일이 동시에 바뀔 때
 * 종전처럼 충돌·재시도된다. 원본 전체로 만든 표시(`complete`)가 없는 해는 날짜별 원본 조회로
 * 폴백한다(조각 문서를 전체로 오해하면 공휴일 가산이 조용히 빠진다).
 */
export async function readHolidaySet(
  transaction: Transaction,
  db: Firestore,
  dates: Iterable<string>,
): Promise<Set<string>> {
  const list = [...new Set(dates)];
  if (list.length === 0) return new Set();
  const years = [...new Set(list.map(holidayIndexYearIdOfDate))];
  const indexSnaps = await transaction.getAll(
    ...years.map((year) => db.collection(HOLIDAY_INDEX_COLLECTION).doc(year)),
  );
  const holidays = new Set<string>();
  const fallbackDates: string[] = [];
  indexSnaps.forEach((snap, index) => {
    const data = snap.data();
    const yearDates = list.filter((date) => holidayIndexYearIdOfDate(date) === years[index]);
    if (!isCompleteHolidayIndex(data)) {
      fallbackDates.push(...yearDates);
      return;
    }
    const indexed = (data?.dates ?? {}) as Record<string, unknown>;
    for (const date of yearDates) if (typeof indexed[date] === "string") holidays.add(date);
  });
  if (fallbackDates.length > 0) {
    const snaps = await transaction.getAll(...fallbackDates.map((date) => db.collection("holidays").doc(date)));
    snaps.filter((snap) => snap.exists).forEach((snap) => holidays.add(snap.id));
  }
  return holidays;
}

/**
 * 가산이 바뀐 형제의 커밋 뒤 모습 — 문서 update(가산·수정 시각·수정자)를 반영한 것. 감사 로그와 대상자-월 캐시 write-through
 * (`clientMonthWriteThrough.ts`)가 같은 값을 쓴다 — 따로 만들면 캐시가 문서와 어긋난다.
 */
export function siblingAfterBonusUpdate(schedule: Schedule, bonusHours: number, actorUid: string, now: string): Schedule {
  const { bonusHours: _previous, ...rest } = schedule;
  void _previous;
  return { ...rest, ...(bonusHours > 0 && { bonusHours }), updatedBy: actorUid, updatedAt: now };
}

/**
 * 형제 문서의 bonusHours 재배분을 쓰고 감사 로그를 남긴다.
 * 급여·청구에 영향이 있는 값이라 저장(POST)·삭제(DELETE) 어느 쪽으로 바뀌든 기록한다.
 */
export function applySiblingBonusUpdates(
  transaction: Transaction,
  db: Firestore,
  updates: Array<{ schedule: Schedule; bonusHours: number }>,
  actor: AuditActor,
  now: string,
): void {
  for (const { schedule, bonusHours } of updates) {
    transaction.update(db.collection("schedules").doc(schedule.id), {
      bonusHours: bonusHours > 0 ? bonusHours : FieldValue.delete(),
      updatedAt: now,
      updatedBy: actor.uid,
    });
    transaction.set(db.collection("auditLogs").doc(), buildScheduleAuditLog({
      action: "schedule.update",
      actor,
      schedule: siblingAfterBonusUpdate(schedule, bonusHours, actor.uid, now),
      timestamp: now,
    }));
  }
}
