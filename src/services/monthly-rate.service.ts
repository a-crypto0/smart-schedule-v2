// src/services/monthly-rate.service.ts
import { doc, getDoc, onSnapshot, Unsubscribe } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import type { MonthlyRateScope, MonthlyRateSheet } from "@/types";
import { getRequiredIdToken } from "./api-client";
import { notifySubscriptionError } from "@/utils/subscriptionError";

function rateDocId(scope: MonthlyRateScope, year: number, month: number): string {
  return `${scope}-${year}-${String(month).padStart(2, "0")}`;
}

export function subscribeMonthlyRate(
  scope: MonthlyRateScope,
  year: number,
  month: number,
  cb: (sheet: MonthlyRateSheet | null) => void,
): Unsubscribe {
  const ref = doc(db, COLLECTIONS.MONTHLY_RATES, rateDocId(scope, year, month));
  return onSnapshot(
    ref,
    (snap) => {
      cb(snap.exists() ? ({ id: snap.id, ...snap.data() } as MonthlyRateSheet) : null);
    },
    (err) => notifySubscriptionError("subscribeMonthlyRate", err),
  );
}

/** 일회성 조회 — "전월 값 불러오기"용 */
export async function fetchMonthlyRate(
  scope: MonthlyRateScope,
  year: number,
  month: number,
): Promise<MonthlyRateSheet | null> {
  const snap = await getDoc(doc(db, COLLECTIONS.MONTHLY_RATES, rateDocId(scope, year, month)));
  return snap.exists() ? ({ id: snap.id, ...snap.data() } as MonthlyRateSheet) : null;
}

export async function saveMonthlyRate(input: {
  scope: MonthlyRateScope;
  year: number;
  month: number;
  defaultRate: number;
  rates: Record<string, number>;
}): Promise<void> {
  const token = await getRequiredIdToken();
  const response = await fetch("/api/monthly-rates", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Failed to save monthly rates");
  }
}
