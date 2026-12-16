// src/services/unit-price.service.ts
import {
  collection, getDocs,
  query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { listenMetered } from "./read-meter";
import { db } from "@/lib/firestore";
import { COLLECTIONS } from "@/constants";
import type { UnitPrice } from "@/types";
import { sendBatched } from "./api-client";
import { notifySubscriptionError } from "@/utils/subscriptionError";
import { createSharedSubscription } from "./shared-subscription";

function unitPricesByYearQuery(year: number) {
  return query(
    collection(db, COLLECTIONS.UNIT_PRICES),
    where("year", "==", year),
    orderBy("service"),
    orderBy("minMinutes")
  );
}

export function subscribeUnitPricesByYear(
  year: number,
  cb: (prices: UnitPrice[]) => void
): Unsubscribe {
  return listenMetered("unitPrices.year", unitPricesByYearQuery(year), (snap) => {
    cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as UnitPrice)));
  }, (err) => notifySubscriptionError("subscribeUnitPrices", err));
}

/** 근무표 현황·홈이 떠난 뒤 단가표 리스너를 남겨 두는 시간 — 그동안 오가면 다시 읽지 않는다. */
export const SHARED_UNIT_PRICE_LINGER_MS = 10 * 60_000;

const sharedUnitPrices = createSharedSubscription<number, UnitPrice[]>((year, emit, fail) =>
  listenMetered("unitPrices.year", unitPricesByYearQuery(year), (snap) => {
    emit(snap.docs.map((d) => ({ id: d.id, ...d.data() } as UnitPrice)));
  }, (err) => {
    notifySubscriptionError("subscribeUnitPrices", err);
    fail();
  }), SHARED_UNIT_PRICE_LINGER_MS);

/**
 * 그 해 단가표를 **탭 안에서 나눠 쓰는** 구독 — 근무표 현황(요양급여 금액)과 사회복지사 홈(오늘 기준 잔액 — 설계 D6-11)이
 * 리스너 하나를 쓴다(`createSharedSubscription`). 관리 화면의 단가표 편집은 바로 보이도록 따로 구독한다(`subscribeUnitPricesByYear`).
 */
export function subscribeSharedUnitPricesByYear(year: number, cb: (prices: UnitPrice[]) => void): Unsubscribe {
  return sharedUnitPrices(year, cb);
}

/** 일회성 조회 — "전년도 복사"용 */
export async function fetchUnitPricesByYear(year: number): Promise<UnitPrice[]> {
  const q = query(
    collection(db, COLLECTIONS.UNIT_PRICES),
    where("year", "==", year),
    orderBy("service"),
    orderBy("minMinutes"),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as UnitPrice));
}

export async function saveUnitPrice(
  data: Omit<UnitPrice, "id" | "createdAt" | "updatedAt">,
  id?: string
): Promise<void> {
  await saveUnitPricesBatch([{ ...data, ...(id && { id }) }]);
}

export async function deleteUnitPrice(id: string): Promise<void> {
  await deleteUnitPricesBatch([id]);
}

export async function saveUnitPricesBatch(
  items: Array<Omit<UnitPrice, "id" | "createdAt" | "updatedAt"> & { id?: string }>,
): Promise<void> {
  await sendBatched("/api/unit-prices", items, { method: "POST", key: "items", fallback: "Failed to save unit prices" });
}

export async function deleteUnitPricesBatch(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await sendBatched("/api/unit-prices", ids, { method: "DELETE", key: "ids", fallback: "Failed to delete unit prices" });
}
