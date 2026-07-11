// src/services/house-coach.service.ts
import {
  collection, doc,
  onSnapshot, getDocs, query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import { getMonthRange } from "@/utils/dateHelpers";
import type { HouseCoachConfig, HouseCoachShift } from "@/types";
import { getRequiredIdToken } from "./api-client";
import { notifySubscriptionError } from "@/utils/subscriptionError";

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

function shiftDate(date: string, delta: number): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + delta)).toISOString().slice(0, 10);
}

/**
 * 근무 저장 사전검증용 — 대상 날짜 ±1일 범위의 주거코치 근무를 일회성 조회한다.
 * 겸직 이중배정(같은 사람의 주거코치 근무와 지원인력 근무 겹침) 사전 검사에 쓴다.
 * 서버 route가 트랜잭션에서 읽는 범위(±1일)와 동일.
 */
export async function fetchHouseCoachShiftsForMutationDate(date: string): Promise<HouseCoachShift[]> {
  const q = query(
    collection(db, COLLECTIONS.HOUSE_COACH_SHIFTS),
    where("date", ">=", shiftDate(date, -1)),
    where("date", "<=", shiftDate(date, 1)),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as HouseCoachShift));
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

export async function saveHouseCoachShiftsBatch(
  items: Array<Omit<HouseCoachShift, "id" | "createdAt" | "updatedAt"> & { id?: string }>,
): Promise<void> {
  const token = await getRequiredIdToken();
  const response = await fetch("/api/house-coach-shifts", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ items }),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || "Failed to save house coach shifts");
  }
}

export async function deleteHouseCoachShiftsBatch(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const token = await getRequiredIdToken();
  for (let i = 0; i < ids.length; i += 200) {
    const response = await fetch("/api/house-coach-shifts", {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ ids: ids.slice(i, i + 200) }),
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Failed to delete house coach shifts");
    }
  }
}
