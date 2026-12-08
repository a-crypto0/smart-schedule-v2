// src/features/calendar/components/summary/useUnitPricesByYear.ts
// 그 해 장기요양 단가표 구독 — 현황 패널이 요양급여 금액을 계산할 때 쓴다(A5-060: 패널 본문에서 구독을 뺐다).
"use client";
import { useEffect, useState } from "react";
import { subscribeUnitPricesByYear } from "@/services/unit-price.service";
import type { UnitPrice } from "@/types";

export function useUnitPricesByYear(year: number): UnitPrice[] {
  const [unitPrices, setUnitPrices] = useState<UnitPrice[]>([]);
  useEffect(() => subscribeUnitPricesByYear(year, setUnitPrices), [year]);
  return unitPrices;
}
