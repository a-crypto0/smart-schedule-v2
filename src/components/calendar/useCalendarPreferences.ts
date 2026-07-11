// src/components/calendar/useCalendarPreferences.ts
// UnifiedCalendar의 localStorage 기반 화면 설정(범례 열림·드래그 힌트·카드 색 기준·
// 뷰 모드·현황 패널 열림)을 분리한 훅. hydration mismatch 방지를 위해 초기값은 mount 후
// 복원한다. 동작은 UnifiedCalendar에 인라인이던 이펙트/토글과 동일하게 유지한다.
"use client";
import { useEffect, useState } from "react";
import { hasRole } from "@/utils/roles";
import type { AppUser } from "@/types";

export type CalendarView = "month" | "agenda" | "matrix";
export type CalendarColorBy = "service" | "worker";

export interface CalendarPreferences {
  showLegend: boolean;
  toggleLegend: () => void;
  dragHintDismissed: boolean;
  dismissDragHint: () => void;
  colorBy: CalendarColorBy;
  toggleColorBy: () => void;
  view: CalendarView;
  changeView: (next: CalendarView) => void;
  showSummaryPanel: boolean;
  setSummaryPanelOpen: (open: boolean) => void;
}

export function useCalendarPreferences(
  { user, isWorkerOnly }: { user: AppUser | null; isWorkerOnly: boolean },
): CalendarPreferences {
  const [showLegend, setShowLegend] = useState(false);
  const [colorBy, setColorBy] = useState<CalendarColorBy>("service"); // 카드 색 기준
  const [view, setView] = useState<CalendarView>("month");
  const [dragHintDismissed, setDragHintDismissed] = useState(true);
  const [showSummaryPanel, setShowSummaryPanel] = useState(false);
  const [summaryPanelInitialized, setSummaryPanelInitialized] = useState(false);

  // 범례 표시 상태 복원 (hydration mismatch 방지를 위해 mount 후 적용)
  useEffect(() => {
    try {
      const saved = localStorage.getItem("calendarLegendOpen");
      setShowLegend(saved === null ? true : saved === "1");
    } catch {
      setShowLegend(true);
    }
  }, []);

  // 드래그 이동 힌트 노출 여부 복원 (mount 후 — hydration mismatch 방지)
  useEffect(() => {
    try {
      setDragHintDismissed(localStorage.getItem("calendarDragHintDismissed") === "1");
    } catch {
      setDragHintDismissed(false);
    }
  }, []);

  const dismissDragHint = () => {
    setDragHintDismissed(true);
    try { localStorage.setItem("calendarDragHintDismissed", "1"); } catch { /* storage 불가 환경 무시 */ }
  };

  const toggleLegend = () => {
    setShowLegend((v) => {
      const next = !v;
      try { localStorage.setItem("calendarLegendOpen", next ? "1" : "0"); } catch { /* storage 불가 환경 무시 */ }
      return next;
    });
  };

  // 카드 색 기준(서비스/지원인력) 복원 + 토글
  useEffect(() => {
    try {
      const saved = localStorage.getItem("calendarColorBy");
      if (saved === "worker" || saved === "service") setColorBy(saved);
    } catch { /* storage 불가 환경 무시 */ }
  }, []);

  const toggleColorBy = () => {
    setColorBy((v) => {
      const next = v === "worker" ? "service" : "worker";
      try { localStorage.setItem("calendarColorBy", next); } catch { /* storage 불가 환경 무시 */ }
      return next;
    });
  };

  // 현황 패널 열림 복원 — 저장값 우선, 없으면 사회복지사(staff)는 기본 열림.
  // 달력을 편집하며 현황 변화를 바로 확인할 수 있도록 데스크톱(md+)은 오른쪽에 도킹된다.
  // md 미만(모바일)은 패널이 화면을 덮는 오버레이라 자동 열림을 하지 않는다.
  useEffect(() => {
    if (!user || summaryPanelInitialized) return;
    setSummaryPanelInitialized(true);
    if (!window.matchMedia("(min-width: 768px)").matches) return;
    try {
      const saved = localStorage.getItem("calendarSummaryOpen");
      if (saved !== null) {
        setShowSummaryPanel(saved === "1");
        return;
      }
    } catch { /* storage 불가 환경 무시 */ }
    if (hasRole(user, "staff")) setShowSummaryPanel(true);
  }, [user, summaryPanelInitialized]);

  const setSummaryPanelOpen = (open: boolean) => {
    setShowSummaryPanel(open);
    try { localStorage.setItem("calendarSummaryOpen", open ? "1" : "0"); } catch { /* storage 불가 환경 무시 */ }
  };

  // 뷰 모드 복원: 저장값 우선, 없으면 worker 또는 모바일 폭에서 목록 뷰 기본
  useEffect(() => {
    try {
      const saved = localStorage.getItem("calendarViewMode");
      if (saved === "agenda" || saved === "month" || saved === "matrix") {
        setView(saved);
        return;
      }
    } catch { /* storage 불가 환경 무시 */ }
    if (isWorkerOnly || window.matchMedia("(max-width: 767px)").matches) {
      setView("agenda");
    }
  }, [isWorkerOnly]);

  const changeView = (next: CalendarView) => {
    setView(next);
    try { localStorage.setItem("calendarViewMode", next); } catch { /* storage 불가 환경 무시 */ }
  };

  return {
    showLegend, toggleLegend,
    dragHintDismissed, dismissDragHint,
    colorBy, toggleColorBy,
    view, changeView,
    showSummaryPanel, setSummaryPanelOpen,
  };
}
