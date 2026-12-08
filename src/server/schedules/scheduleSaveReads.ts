// src/server/schedules/scheduleSaveReads.ts
// 근무 저장(POST /api/schedules) 트랜잭션의 **읽기 단계** — 판정(`checkScheduleWriteBatch`)·가산 재배분·캐시 계획이 쓸 것을
// 쓰기 전에 한 번에 읽는다. 라우트에 인라인으로 있던 읽기를 옮겼다(3-3 / B1 3-B, A3-040).
//
// ⚠️ 읽기 **단계**(3-4 3-c · P14 — 단계 안의 읽기는 서로 기대지 않아 함께 보낸다, `readConcurrently`). 바꾸면 `schedules.mutationTrace.test.ts`의
//   단계 지문이 깨진다:
//   ① 수정 대상 문서 — 락 id와 조회 범위가 수정 전 날짜·대상자·근무자에 기댄다.
//   ② 날짜·연간 락 — ⚠️ 검증 조회보다 **먼저 끝나야** 한다. 같은 날짜를 만지는 트랜잭션은 락 문서에서 줄을 서는데, 락을 쥐기 전에 조회가
//      처리되면 그사이 커밋된 다른 저장을 못 본 채 판정한다(겹침 판정 경합). 그래서 ③과 함께 보내지 않는다.
//   ③ 대상자·인력 문서 · 검증 조회(근무자 축 → 대상자 축) · 겸직 주거코치 근무 · 공휴일 색인(조각이면 날짜별 원본이 한 단계 뒤) · 돌봄코치 연간.
// 읽는 것(문서·조회 조건)은 직렬로 읽던 때와 같다 — 읽기 집합 지문이 그대로다. 직렬로 본 순서는 ① → ② → ③(넘긴 순서)이고, 읽기가 실패하면
// 그 순서의 첫 오류를 던진다(SDK가 그 오류로 재시도를 정한다).
// 사전 판정(POST /api/schedules/check)도 이 함수다 — 락만 빼고 같은 것을 읽는다(`purpose: "check"` — ②가 없다).
// 검증 조회는 이번 변경에 관여하는 근무자·대상자 축만 읽는다 — 범위를 좁혀 읽기를 줄이려 하지 않는다(과거 버그 4건이 이 경로다).
import type { DocumentData, DocumentReference, Firestore, Transaction } from "@/server/firebase/firestore";
import { shiftDate, occupiedDates } from "@/domain/shared/dateHelpers";
import { collectTypeAGroupKeys, TYPE_A_SIBLING_DATE_PADDING } from "@/domain/schedule/typeABonusAllocation";
import { isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import { scheduleAttributedYears } from "@/domain/schedule/careCoachLimit";
import type { TimeSlot } from "@/domain/schedule/overlap";
import type { Client, Schedule, ScheduleWriteInput } from "@/types";
import {
  acquireMutationLocks,
  collectScheduleLockIds,
  mapScheduleDoc,
  readCoachShiftSlots,
  readConcurrently,
  readHolidaySet,
  readScopedSchedules,
} from "@/server/schedules/scheduleTransaction";
import { assertScheduleBatchDateSpan } from "@/server/schedules/scheduleRequestGuards";
import { ANNUAL_LIMIT_SERVICE, hasAnnualLimit } from "@/domain/service/serviceRegistry";

export interface ScheduleSaveReads {
  /** 이 요청이 고치는 근무의 수정 전 문서 */
  existingById: Map<string, Schedule>;
  /** 항목·수정 전 문서가 가리키는 대상자(없는 문서는 data가 비어 있다 — 판정이 비활성으로 본다) */
  clients: Map<string, Client>;
  /** 항목이 가리키는 인력 문서(없으면 undefined) */
  workers: Map<string, DocumentData | undefined>;
  /** 쓰기 단계에서 지울 락 — `releaseMutationLocks` */
  lockRefs: DocumentReference[];
  /** 견줄 저장된 근무 — 근무자 축 → 대상자 축 조회 순서 그대로 */
  scopedSchedules: Schedule[];
  /** 같은 사람의 주거코치 실제 근무(겸직 교차 검사) */
  coachShiftSlots: TimeSlot[];
  /** 활동지원·자부담 가산을 다시 배분할 그룹(같은 근무자·같은 시작일, 자정 분할은 익일까지) */
  typeAGroupKeys: Set<string>;
  holidaySet: Set<string>;
  /** 그 해·대상자의 저장된 돌봄코치 근무 — 이 요청이 고치는 근무는 요청 순서와 상관없이 처음부터 뺐다 */
  careCoachAnnualPool: (year: string, clientId: string) => Schedule[];
}

/** 항목과 수정 전 문서가 가리키는 대상자·인력 문서(둘을 함께). */
async function readReferencedDocs(
  transaction: Transaction,
  db: Firestore,
  items: ScheduleWriteInput[],
  existingById: Map<string, Schedule>,
) {
  const clientIds = new Set(items.map((item) => item.clientId));
  const workerIds = new Set(items.map((item) => item.workerId));
  existingById.forEach((item) => clientIds.add(item.clientId));
  const clientRefs = [...clientIds].map((id) => db.collection("clients").doc(id));
  const workerRefs = [...workerIds].map((id) => db.collection("users").doc(id));
  const [clientSnaps, workerSnaps] = await readConcurrently([
    clientRefs.length ? transaction.getAll(...clientRefs) : Promise.resolve([]),
    workerRefs.length ? transaction.getAll(...workerRefs) : Promise.resolve([]),
  ] as const);
  return {
    clients: new Map(clientSnaps.map((snap) => [snap.id, { id: snap.id, ...snap.data() } as Client])),
    workers: new Map(workerSnaps.map((snap) => [snap.id, snap.data()])),
  };
}

/**
 * 검증 조회 범위 — 저장할 항목과 수정 전 문서의 날짜 ±2일, 관여하는 근무자(공백 제외)·대상자.
 *
 * ±2일. ±1은 겹침 검사에는 충분하지만 가산 캡 그룹에는 모자란다: 자정 분할(splitBonusAtMidnight) 근무는
 * 시작일과 익일 두 그룹에 걸치므로, D±1에서 시작한 형제가 만드는 그룹(D−1 … D+2)까지 구성원이 빠짐없이 읽혀야
 * 재배분이 불완전한 집합으로 계산되지 않는다.
 * 충돌검사·한도·가산 재배분은 모두 "같은 근무자" 또는 "같은 대상자" 안에서만 성립하므로 조직 전체 기간이 아니라
 * 이번 변경에 관련된 근무자·대상자 축으로 좁힌다(검증 결과는 동일하고 읽기량만 줄어든다 — 대형 배치에서 수천 건 → 수십 건).
 */
function saveScope(sources: Array<Pick<Schedule, "date" | "workerId" | "clientId">>) {
  const minDate = sources
    .map((item) => shiftDate(item.date, -TYPE_A_SIBLING_DATE_PADDING))
    .sort()[0];
  const maxDate = sources
    .map((item) => shiftDate(item.date, TYPE_A_SIBLING_DATE_PADDING))
    .sort()
    .at(-1)!;
  const workerIds = [...new Set(
    sources.map((item) => item.workerId).filter((id): id is string => !!id && !isVacantWorkerId(id)),
  )];
  const clientIds = [...new Set(sources.map((item) => item.clientId).filter(Boolean))];
  return { minDate, maxDate, workerIds, clientIds };
}

/**
 * 공휴일을 읽을 날짜 — 저장 항목이 걸치는 날짜와 [minDate, maxDate] 전체 + 하루.
 * 재배분 대상이 되는 형제는 전부 [minDate, maxDate] 안에서 시작하고, 자정을 넘기면 그 다음날까지 걸친다.
 * (이전에는 그룹 날짜와 D+1만 읽어, D−1에서 시작한 자정 분할 형제의 공휴일 여부를 모른 채 재계산해 저장된 가산을
 *  깎아 쓰는 버그가 있었다. DELETE 경로는 D−1까지 읽고 있어 두 경로가 비대칭이었다.)
 */
function saveHolidayDates(items: ScheduleWriteInput[], minDate: string, maxDate: string): Set<string> {
  const dates = new Set(items.flatMap((item) => occupiedDates(item)));
  for (let date = minDate; date <= maxDate; date = shiftDate(date, 1)) {
    dates.add(date);
    dates.add(shiftDate(date, 1));
  }
  return dates;
}

/** 돌봄코치 항목이 귀속되는 (연도, 대상자)마다 그 해 저장된 돌봄코치 근무 — 고치는 근무는 뺀다. */
async function readCareCoachAnnualPools(
  transaction: Transaction,
  db: Firestore,
  items: ScheduleWriteInput[],
  mutatingIds: Set<string>,
): Promise<Map<string, Schedule[]>> {
  const annualKeys = new Set(items
    .filter((item) => hasAnnualLimit(item.service))
    .flatMap((item) => scheduleAttributedYears(item).map((year) => `${year}:${item.clientId}`)));
  const keys = [...annualKeys];
  // (연도, 대상자)마다 조회 1건 — 서로 기대지 않아 함께 보낸다.
  const snaps = await readConcurrently(keys.map((key) => {
    const [year, clientId] = key.split(":");
    return transaction.get(
      db.collection("schedules")
        .where("clientId", "==", clientId)
        .where("service", "==", ANNUAL_LIMIT_SERVICE)
        // 전년도 12/31 야간 근무의 1/1 이후 구간도 해당 연도 한도에 포함한다.
        .where("date", ">=", `${Number(year) - 1}-12-31`)
        .where("date", "<=", `${year}-12-31`),
    );
  }));
  // 이 요청이 고치는 근무는 요청 순서와 상관없이 처음부터 뺀다. 같은 요청에서 앞서 통과한 돌봄코치 근무는
  // 판정 함수(checkScheduleWriteBatch)가 그 해 풀에 더한다.
  return new Map(keys.map((key, index) => [
    key,
    snaps[index].docs.map(mapScheduleDoc).filter((schedule) => !mutatingIds.has(schedule.id)),
  ]));
}

/**
 * 저장 트랜잭션의 읽기 전부(단계는 파일 머리). 수정 대상이 없으면 `schedule-not-found`, 수정 전 문서까지 넣은 기간이 길면
 * `invalid-schedule-batch-span`을 던진다(입구 검사는 저장 항목만 본다) — 둘 다 락·검증 조회를 읽기 전이다.
 *
 * `purpose: "check"`는 사전 판정(POST /api/schedules/check — 읽기 전용 트랜잭션)이다. 락만 읽지 않고(`lockRefs`는 빈 목록) 나머지는
 * 같은 단계·같은 조건으로 읽는다 — 락은 쓰는 트랜잭션끼리 줄 세우는 것이라 쓰지 않는 판정에는 필요 없다(`schedules/check.test.ts`가 대조한다).
 */
export async function readScheduleSaveContext(
  transaction: Transaction,
  db: Firestore,
  items: ScheduleWriteInput[],
  mutatingIds: Set<string>,
  purpose: "save" | "check" = "save",
): Promise<ScheduleSaveReads> {
  // ① 수정 대상 문서.
  const updateRefs = items
    .filter((item): item is ScheduleWriteInput & { id: string } => Boolean(item.id))
    .map((item) => db.collection("schedules").doc(item.id));
  const updateSnaps = updateRefs.length ? await transaction.getAll(...updateRefs) : [];
  const existingById = new Map(updateSnaps.map((snap) => [snap.id, mapScheduleDoc(snap)]));
  if (updateSnaps.some((snap) => !snap.exists)) throw new Error("schedule-not-found");
  const sources = [...items, ...existingById.values()];
  assertScheduleBatchDateSpan(sources);

  // ② 락 — 수정으로 날짜가 바뀌면 기존 날짜도 잠가야 하므로 저장할 항목과 기존 문서를 함께 넣는다.
  //    ⚠️ ③보다 먼저 끝나야 한다(파일 머리 — 락을 쥔 뒤에 읽은 조회만 같은 날짜의 다른 저장과 줄을 선다).
  const lockRefs = purpose === "save" ? await acquireMutationLocks(transaction, db, collectScheduleLockIds(sources)) : [];

  // ③ 서로 기대지 않는 읽기를 함께. 겸직(주거코치 + 지원인력) 이중배정 방지: 같은 사람(workerId == coachId)의
  //    주거코치 근무와 시간이 겹치는지 교차 검사한다.
  const { minDate, maxDate, workerIds, clientIds } = saveScope(sources);
  const [{ clients, workers }, scopedSchedules, coachShiftSlots, holidaySet, annualPools] = await readConcurrently([
    readReferencedDocs(transaction, db, items, existingById),
    readScopedSchedules(transaction, db, { workerIds, clientIds, minDate, maxDate }),
    readCoachShiftSlots(transaction, db, workerIds, minDate, maxDate),
    readHolidaySet(transaction, db, saveHolidayDates(items, minDate, maxDate)),
    readCareCoachAnnualPools(transaction, db, items, mutatingIds),
  ] as const);

  // 활동지원·자부담 가산 재배분 대상 그룹(같은 근무자·같은 시작일).
  // 수정으로 근무자/날짜/서비스가 바뀌는 경우 기존 문서 쪽 그룹도 재배분해야 한다.
  // splitBonusAtMidnight 자정 넘김 근무는 익일 그룹까지 대상에 포함한다.
  const typeAGroupKeys = collectTypeAGroupKeys([
    ...items.map((item) => ({
      workerId: item.workerId,
      date: item.date,
      service: item.service,
      isOvernightEnd: item.isOvernightEnd,
      splitBonusAtMidnight: clients.get(item.clientId)?.splitBonusAtMidnight === true,
    })),
    ...existingById.values(),
  ]);

  return {
    existingById,
    clients,
    workers,
    lockRefs,
    scopedSchedules: [...scopedSchedules.values()],
    coachShiftSlots,
    typeAGroupKeys,
    holidaySet,
    careCoachAnnualPool: (year, clientId) => annualPools.get(`${year}:${clientId}`) ?? [],
  };
}
