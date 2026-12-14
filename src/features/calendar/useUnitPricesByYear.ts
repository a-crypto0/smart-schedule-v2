// src/features/calendar/useUnitPricesByYear.ts
// 그 해 장기요양 단가표 — 근무표 현황(요양급여 금액)과 사회복지사 홈(오늘 기준 잔액)이 탭 안에서 리스너 하나를 나눠 쓴다
// (`subscribeSharedUnitPricesByYear` — 설계 D6-11). 받기 전·꺼져 있으면 null — 0원으로 세면 잔액이 부푼다.
"use client";
import { useEffect, useState } from "react";
import { subscribeSharedUnitPricesByYear } from "@/services/unit-price.service";
import type { UnitPrice } from "@/types";

export function useUnitPricesByYear(year: number, enabled = true): UnitPrice[] | null {
  const [loaded, setLoaded] = useState<{ year: number; prices: UnitPrice[] } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    return subscribeSharedUnitPricesByYear(year, (prices) => setLoaded({ year, prices }));
  }, [year, enabled]);
  return enabled && loaded?.year === year ? loaded.prices : null;
}
