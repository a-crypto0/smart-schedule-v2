// src/services/house-coach.service.ts
import {
  collection, doc, getDocs,
  onSnapshot, query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import { getMonthRange } from "@/domain/shared/dateHelpers";
import { chunkForInQuery } from "@/domain/shared/inQueryChunk";
import type { HouseCoachConfig, HouseCoachShift } from "@/types";
import { getRequiredIdToken } from "./api-client";
import { notifySubscriptionError } from "@/utils/subscriptionError";
import { MAX_WRITE_BATCH_ITEMS } from "@/domain/shared/batchLimits";

const HOUSE_COACH_CONFIG_DOC = "houseCoachConfig";

/** 근무 코드 프리셋 + 코치별 급여 파라미터 구독 (rules: admin/staff/coach 읽기 허용) */
export function subscribeHouseCoachConfig(
  cb: (config: HouseCoachConfig | null) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, COLLECTIONS.SETTINGS, HOUSE_COACH_CONFIG_DOC),
    (snap) => cb(snap.exists() ? (snap.data() as HouseCoachConfig) : null),
    (err) => console.error("subscribeHouseCoachConfig:", err),
  );
}

/** 근무 코드 프리셋 + 코치별 파라미터 저장 — 서버 경계(admin 전용) */
export async function saveHouseCoachConfig(
  config: Omit<HouseCoachConfig, "updatedAt">,
): Promise<void> {
  const token = await getRequiredIdToken();
  const response = await fetch("/api/house-coach-config", {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(config),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || "Failed to save house coach config");
  }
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
  return onSnapshot(q, (snap) => {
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
  // 빈 목록이면 조건 없는 전체 조회로 흐르지 않게 청크를 순회하는 형태로만 쓴다.
  const snaps = await Promise.all(chunkForInQuery([...new Set(coachIds)]).map((chunk) => getDocs(query(
    collection(db, COLLECTIONS.HOUSE_COACH_SHIFTS),
    where("coachId", "in", chunk),
    where("date", ">=", from),
    where("date", "<=", to),
  ))));
  return snaps.flatMap((snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() } as HouseCoachShift)));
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
  const token = await getRequiredIdToken();
  const deleteIds = options.deleteIds ?? [];
  const response = await fetch("/api/house-coach-shifts", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(deleteIds.length > 0 ? { items, deleteIds } : { items }),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || "Failed to save house coach shifts");
  }
}

export async function deleteHouseCoachShiftsBatch(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const token = await getRequiredIdToken();
  for (let i = 0; i < ids.length; i += MAX_WRITE_BATCH_ITEMS) {
    const response = await fetch("/api/house-coach-shifts", {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ ids: ids.slice(i, i + MAX_WRITE_BATCH_ITEMS) }),
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Failed to delete house coach shifts");
    }
  }
}
