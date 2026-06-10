// src/services/monthly-rate.service.ts
import { doc, onSnapshot, Unsubscribe } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import type { MonthlyRateScope, MonthlyRateSheet } from "@/types";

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
    (err) => console.error("subscribeMonthlyRate:", err),
  );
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

async function getRequiredIdToken(): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error("User not authenticated");
  return currentUser.getIdToken();
}
