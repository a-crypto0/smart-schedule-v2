// src/server/cache/reportSourceQueries.ts
// 보고서 캐시가 미스 때 원본 근무를 읽는 조회 — **필요한 서비스·근무자·대상자만** 읽는다.
//
// 급여·자부담 미스는 예전에 그 달 근무 전체(≈6,000건)를 읽고 대부분을 버렸다(2026-10-15 한도 초과 조사).
// 좁힌 조회가 전체 조회와 같은 요약을 만든다는 것은 `tests/integration/reportCache.route.test.ts`가 고정한다.
import type { Firestore } from "@/server/firebase/firestore";
import { chunkForInQuery } from "@/domain/shared/inQueryChunk";
import { isTypeABonusService } from "@/domain/schedule/workCalculation";
import { isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import type { Schedule } from "@/types";

export const SELF_PAY_SERVICE = "자부담";

export async function fetchSchedules(db: Firestore, from: string, to: string): Promise<Schedule[]> {
  const snap = await db.collection("schedules").where("date", ">=", from).where("date", "<=", to).get();
  return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() } as Schedule));
}

/** 복합 인덱스가 아직 없을 때의 오류(FAILED_PRECONDITION). 배포 순서가 어긋나도 화면이 깨지지 않게 폴백한다. */
function isMissingIndexError(error: unknown): boolean {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
  return code === 9 || (typeof message === "string" && /requires an index/i.test(message));
}

/**
 * 범위 안에서 **이 서비스들만** 읽는다(인덱스 `schedules (service, date)`).
 *
 * 급여·자부담 미스는 예전에 월 전체 서비스(≈6,000건)를 읽고 대부분을 버렸다. 인덱스가 아직
 * 배포되지 않았으면 종전 조회로 폴백한다 — 결과는 같고 읽기만 많다(배포 순서 사고 방지).
 */
export async function fetchSchedulesOfServices(
  db: Firestore,
  services: readonly string[],
  from: string,
  to: string,
): Promise<Schedule[]> {
  try {
    const snap = await db.collection("schedules")
      .where("service", "in", [...services])
      .where("date", ">=", from)
      .where("date", "<=", to)
      .get();
    return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() } as Schedule));
  } catch (error) {
    if (!isMissingIndexError(error)) throw error;
    console.warn("schedules (service, date) index missing — falling back to the unfiltered range query");
    return (await fetchSchedules(db, from, to)).filter((schedule) => services.includes(schedule.service));
  }
}

/** `field in ids` + 날짜 범위. 인덱스 `schedules (workerId, date)`·`(clientId, date)`는 이미 배포돼 있다. */
async function fetchSchedulesIn(
  db: Firestore,
  field: "workerId" | "clientId",
  ids: string[],
  from: string,
  to: string,
): Promise<Schedule[]> {
  const snaps = await Promise.all(chunkForInQuery(ids).map((chunk) => db.collection("schedules")
    .where(field, "in", chunk)
    .where("date", ">=", from)
    .where("date", "<=", to)
    .get()));
  return snaps.flatMap((snap) => snap.docs.map((doc) => ({ id: doc.id, ...doc.data() } as Schedule)));
}

/**
 * 범위 안에서 **이 대상자들의** 근무만 — 현황 이월 캐시의 증분 재계산이 바뀐 대상자만 다시 읽는다.
 * 대상자 한 명의 근무는 한 조회에만 들어가므로 순서(날짜·문서 id)가 전체 조회와 같다.
 */
export function fetchSchedulesOfClients(
  db: Firestore,
  clientIds: string[],
  from: string,
  to: string,
): Promise<Schedule[]> {
  return fetchSchedulesIn(db, "clientId", clientIds, from, to);
}

/**
 * 자부담 명세서에 필요한 근무만 — 자부담 근무 + **그 근무자들의** 활동지원·자부담 근무.
 *
 * 가산 일 4h 캡은 같은 근무자·같은 날의 활동지원과 공유한다(`selfPay.ts`). 캡 그룹은
 * (근무자, 날짜)라 자부담이 있는 근무자의 같은 범위 type A 근무만 있으면 배분 결과가 같다.
 */
export async function fetchSelfPaySchedules(db: Firestore, from: string, to: string): Promise<Schedule[]> {
  const selfPay = await fetchSchedulesOfServices(db, [SELF_PAY_SERVICE], from, to);
  const workerIds = [...new Set(selfPay.map((schedule) => schedule.workerId).filter((id) => !!id && !isVacantWorkerId(id)))];
  const sameWorkers = workerIds.length > 0 ? await fetchSchedulesIn(db, "workerId", workerIds, from, to) : [];
  const byId = new Map<string, Schedule>();
  for (const schedule of [...selfPay, ...sameWorkers]) {
    if (isTypeABonusService(schedule.service)) byId.set(schedule.id, schedule);
  }
  return [...byId.values()];
}
