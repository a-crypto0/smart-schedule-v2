// src/services/house-coach.service.ts
import {
  collection, doc,
  query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { listenMetered } from "./read-meter";
import { db } from "@/lib/firestore";
import { COLLECTIONS } from "@/constants";
import { getMonthRange } from "@/domain/shared/dateHelpers";
import { getDocsInChunks } from "./firestore-chunks";
import type { HouseCoachConfig, HouseCoachConfigInput, HouseCoachPayroll, HouseCoachShift } from "@/types";
import { apiSend, sendBatched } from "./api-client";
import { notifySubscriptionError } from "@/utils/subscriptionError";

const HOUSE_COACH_CONFIG_DOC = "houseCoachConfig";
const HOUSE_COACH_PAYROLL_DOC = "houseCoachPayroll";

/** 근무 코드 프리셋 구독 (rules: admin/staff/coach 읽기 허용). 옛 문서에는 급여 파라미터 사본이 남아 있을 수 있다(`coachParams`). */
export function subscribeHouseCoachConfig(
  cb: (config: HouseCoachConfig | null) => void,
): Unsubscribe {
  return listenMetered("houseCoachConfig",
    doc(db, COLLECTIONS.SETTINGS, HOUSE_COACH_CONFIG_DOC),
    (snap) => cb(snap.exists() ? (snap.data() as HouseCoachConfig) : null),
    (err) => console.error("subscribeHouseCoachConfig:", err),
  );
}

/**
 * 코치별 급여 파라미터 구독 — 관리자 화면만 부른다(rules: admin만, 설계 D3-06). 문서가 없으면 null(아직 옮기지 않음 —
 * 화면은 `resolveCoachPayroll`로 프리셋 문서의 옛 사본을 읽는다).
 */
export function subscribeHouseCoachPayroll(
  cb: (payroll: HouseCoachPayroll | null) => void,
): Unsubscribe {
  return listenMetered("houseCoachPayroll",
    doc(db, COLLECTIONS.SETTINGS, HOUSE_COACH_PAYROLL_DOC),
    (snap) => cb(snap.exists() ? (snap.data() as HouseCoachPayroll) : null),
    (err) => console.error("subscribeHouseCoachPayroll:", err),
  );
}

/** 근무 코드 프리셋 + 코치별 파라미터 저장 — 서버 경계(admin 전용). 한 요청이 두 문서를 함께 쓴다. */
export async function saveHouseCoachConfig(
  config: HouseCoachConfigInput,
): Promise<void> {
  await apiSend("/api/house-coach-config", { method: "PUT", json: config, fallback: "Failed to save house coach config" });
}

export function subscribeHouseCoachShiftsByMonth(
  year: number,
  month: number,
  cb: (shifts: HouseCoachShift[]) => void
): Unsubscribe {
  const { from, to } = getMonthRange(year, month);
  const q = query(
    collection(db, COLLECTIONS.HOUSE_COACH_SHIFTS),
    where("date", ">=", from),
    where("date", "<=", to),
    orderBy("date"),
    orderBy("startTime")
  );
  return listenMetered("houseCoachShifts.month", q, (snap) => {
    cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as HouseCoachShift)));
  }, (err) => notifySubscriptionError("subscribeHouseCoachShifts", err));
}

/**
 * 고른 코치들의 [from, to] 근무를 **한 번** 읽는다(구독 아님) — `(coachId, date)` 복합 인덱스.
 * 연차 자동배치가 달 경계 주의 전월 말·익월 초 근무를 채워 서버와 같은 주 52시간 판정을 하려고 쓴다(A2-003).
 * 읽기 = 그 기간 그 코치들의 문서 수(앞뒤 최대 7일씩 — 코치 몇 명이면 수십 건).
 */
export async function fetchHouseCoachShiftsForCoaches(
  coachIds: string[],
  from: string,
  to: string,
): Promise<HouseCoachShift[]> {
  // 빈 목록이면 조회하지 않는다 — 조건 없는 전체 조회로 흐르지 않는다(getDocsInChunks).
  return getDocsInChunks(
    [...new Set(coachIds)],
    (chunk) => query(
      collection(db, COLLECTIONS.HOUSE_COACH_SHIFTS),
      where("coachId", "in", chunk),
      where("date", ">=", from),
      where("date", "<=", to),
    ),
    (d) => ({ id: d.id, ...d.data() } as HouseCoachShift),
  );
}

export async function saveHouseCoachShift(
  data: Omit<HouseCoachShift, "id" | "createdAt" | "updatedAt">,
  id?: string
): Promise<void> {
  await saveHouseCoachShiftsBatch([{ ...data, ...(id && { id }) }]);
}

export async function deleteHouseCoachShift(id: string): Promise<void> {
  await deleteHouseCoachShiftsBatch([id]);
}

/**
 * 저장(+ 선택: 같은 트랜잭션에서 지울 근무 `deleteIds`). 서버가 한 트랜잭션으로 처리하므로
 * 저장이 거부되면 삭제도 일어나지 않는다 — 연차 자동배치가 "삭제만 남는" 상태를 막는 데 쓴다(A2-003).
 */
export async function saveHouseCoachShiftsBatch(
  items: Array<Omit<HouseCoachShift, "id" | "createdAt" | "updatedAt"> & { id?: string }>,
  options: { deleteIds?: string[] } = {},
): Promise<void> {
  const deleteIds = options.deleteIds ?? [];
  // 나누지 않는다 — 저장과 삭제가 한 트랜잭션이어야 한다(서버가 합계 상한을 검사한다).
  await apiSend("/api/house-coach-shifts", {
    method: "POST",
    json: deleteIds.length > 0 ? { items, deleteIds } : { items },
    fallback: "Failed to save house coach shifts",
  });
}

async function deleteHouseCoachShiftsBatch(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await sendBatched("/api/house-coach-shifts", ids, { method: "DELETE", key: "ids", fallback: "Failed to delete house coach shifts" });
}
