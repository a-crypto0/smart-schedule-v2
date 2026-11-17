// src/features/calendar/components/useCalendarFilters.ts
// 달력 필터·레이어 상태(대상자/근무자/바우처 필터, 근무·할일·주거코치 레이어)를
// UnifiedCalendar에서 분리한 훅. 순수 상태 소유 — 파생 로직은 컴포넌트에 남는다.
"use client";
import { useEffect, useState } from "react";
import type { CalendarLayers } from "@/types";

export function useCalendarFilters(initialClients: string[]): {
  layers: CalendarLayers;
  setLayers: React.Dispatch<React.SetStateAction<CalendarLayers>>;
  filterWorkers: string[];
  setFilterWorkers: React.Dispatch<React.SetStateAction<string[]>>;
  filterClients: string[];
  setFilterClients: React.Dispatch<React.SetStateAction<string[]>>;
  filterServices: string[];
  setFilterServices: React.Dispatch<React.SetStateAction<string[]>>;
  clientFilterOpenSignal: number;
  setClientFilterOpenSignal: React.Dispatch<React.SetStateAction<number>>;
  toggleClientFilter: (id: string) => void;
  mobileFilterOpen: boolean;
  setMobileFilterOpen: React.Dispatch<React.SetStateAction<boolean>>;
} {
  // 기본은 근무·할일만. 주거코치는 필요할 때 툴바에서 켜서 본다.
  const [layers, setLayers] = useState<CalendarLayers>({ schedule: true, todo: true, coach: false });
  const [filterWorkers, setFilterWorkers] = useState<string[]>([]);
  const [filterClients, setFilterClients] = useState<string[]>(initialClients);
  // 바우처(서비스) 필터 — 비어 있으면 전체. 대상자·인력과 함께 "화면에 보이는 것"을 정하므로
  // 화면 목록(인쇄·CSV)·이달 삭제·지난달 복사가 같은 술어(domain/schedule/calendarFilter)로 본다.
  // 시나리오 복제는 대상자 축만 본다(반영이 대상자-월 전체를 대체한다).
  const [filterServices, setFilterServices] = useState<string[]>([]);
  // 빈 달력 CTA/근무 추가 버튼에서 대상자 필터 드롭다운을 열기 위한 신호(증가할 때마다 열림)
  const [clientFilterOpenSignal, setClientFilterOpenSignal] = useState(0);
  // 모바일 필터 패널 접힘 상태 — "필터 ▼" 토글과 공유한다. CTA가 신호를 올리면 무조건 펼친다
  // (닫혀 있던 패널 안에서 대상자 드롭다운만 열려 봐야 안 보인다 — 패널 자체가 hidden이었다).
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  useEffect(() => {
    if (clientFilterOpenSignal) setMobileFilterOpen(true);
  }, [clientFilterOpenSignal]);

  // 대상자 이름 버튼 토글 — 눌린 대상자만 필터에 넣거나 뺀다(다중 선택 유지)
  const toggleClientFilter = (id: string) => {
    setFilterClients((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return {
    layers, setLayers, filterWorkers, setFilterWorkers, filterClients, setFilterClients,
    filterServices, setFilterServices,
    clientFilterOpenSignal, setClientFilterOpenSignal, toggleClientFilter,
    mobileFilterOpen, setMobileFilterOpen,
  };
}
