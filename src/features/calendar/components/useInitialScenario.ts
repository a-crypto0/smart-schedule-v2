// src/features/calendar/components/useInitialScenario.ts
"use client";
import { useEffect, useRef } from "react";
import type { ScheduleScenario } from "@/types";

/** 새 창에서 목록 구독이 늦게 도착해도 URL의 시나리오를 한 번만 연다. */
export function useInitialScenario(
  id: string | undefined,
  scenarios: ScheduleScenario[],
  openScenario: (id: string) => void,
) {
  const openedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!id || openedRef.current === id) return;
    if (!scenarios.some((item) => item.id === id)) return;
    openedRef.current = id;
    openScenario(id);
  }, [id, scenarios, openScenario]);
}
