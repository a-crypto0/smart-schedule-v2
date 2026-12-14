// src/services/monthly-rate.service.ts
import { doc, getDoc, Unsubscribe } from "firebase/firestore";
import { listenMetered } from "./read-meter";
import { db } from "@/lib/firestore";
import { COLLECTIONS } from "@/constants";
import type { MonthlyRateScope, MonthlyRateSheet } from "@/types";
import { apiSend } from "./api-client";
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
  return listenMetered("monthlyRates.month",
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
  await apiSend("/api/monthly-rates", { method: "POST", json: input, fallback: "Failed to save monthly rates" });
}
