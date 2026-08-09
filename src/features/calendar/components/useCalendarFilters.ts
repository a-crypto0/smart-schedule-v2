// src/features/calendar/components/useCalendarFilters.ts
// 달력 필터·레이어 상태(대상자/근무자 필터, 근무·할일·주거코치 레이어)를
// UnifiedCalendar에서 분리한 훅. 순수 상태 소유 — 파생 로직은 컴포넌트에 남는다.
"use client";
import { useState } from "react";
import type { CalendarLayers } from "@/types";

export function useCalendarFilters(initialClients: string[]): {
  layers: CalendarLayers;
  setLayers: React.Dispatch<React.SetStateAction<CalendarLayers>>;
  filterWorkers: string[];
  setFilterWorkers: React.Dispatch<React.SetStateAction<string[]>>;
  filterClients: string[];
  setFilterClients: React.Dispatch<React.SetStateAction<string[]>>;
  clientFilterOpenSignal: number;
  setClientFilterOpenSignal: React.Dispatch<React.SetStateAction<number>>;
  toggleClientFilter: (id: string) => void;
} {
  // 기본은 근무·할일만. 주거코치는 필요할 때 툴바에서 켜서 본다.
  const [layers, setLayers] = useState<CalendarLayers>({ schedule: true, todo: true, coach: false });
  const [filterWorkers, setFilterWorkers] = useState<string[]>([]);
  const [filterClients, setFilterClients] = useState<string[]>(initialClients);
  // 빈 달력 CTA/근무 추가 버튼에서 대상자 필터 드롭다운을 열기 위한 신호(증가할 때마다 열림)
  const [clientFilterOpenSignal, setClientFilterOpenSignal] = useState(0);

  // 대상자 이름 버튼 토글 — 눌린 대상자만 필터에 넣거나 뺀다(다중 선택 유지)
  const toggleClientFilter = (id: string) => {
    setFilterClients((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return {
    layers, setLayers, filterWorkers, setFilterWorkers, filterClients, setFilterClients,
    clientFilterOpenSignal, setClientFilterOpenSignal, toggleClientFilter,
  };
}
