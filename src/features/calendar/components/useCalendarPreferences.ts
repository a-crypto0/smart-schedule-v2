// src/features/calendar/components/useCalendarPreferences.ts
// 달력 화면의 뷰 설정(뷰 모드·카드 색·범례·현황 패널·드래그 힌트) + localStorage 영속을
// UnifiedCalendar에서 분리한 훅(동작 불변). 반환 식별자는 종전과 동일해 렌더 코드는 안 바뀐다.
"use client";
import { useEffect, useState } from "react";
import { hasRole } from "@/domain/access/roles";
import type { AppUser } from "@/types";

export type CalendarView = "month" | "agenda" | "matrix";
export type CalendarColorBy = "service" | "worker";

export function useCalendarPreferences(params: { user: AppUser | null; isWorkerOnly: boolean }): {
  view: CalendarView;
  changeView: (next: CalendarView) => void;
  colorBy: CalendarColorBy;
  toggleColorBy: () => void;
  showLegend: boolean;
  toggleLegend: () => void;
  showSummaryPanel: boolean;
  setSummaryPanelOpen: (open: boolean) => void;
  dragHintDismissed: boolean;
  dismissDragHint: () => void;
} {
  const { user, isWorkerOnly } = params;
  const [showLegend, setShowLegend] = useState(false);
  const [colorBy, setColorBy] = useState<CalendarColorBy>("service"); // 카드 색 기준
  const [view, setView] = useState<CalendarView>("month");
  const [dragHintDismissed, setDragHintDismissed] = useState(true);
  const [showSummaryPanel, setShowSummaryPanel] = useState(false);
  const [summaryPanelInitialized, setSummaryPanelInitialized] = useState(false);

  // 범례 표시 상태 복원 (hydration mismatch 방지를 위해 mount 후 적용)
  // 저장값이 없을 때의 기본값만 폭에 따라 다르다 — 데스크톱은 펼침, 모바일은 접힘.
  // 범례는 서비스 수만큼 줄바꿈돼 좁은 화면에서 일정 두세 건만큼을 밀어낸다.
  // 사용자가 한 번이라도 토글하면 저장값이 생기고, 그 뒤로는 폭과 무관하게 그 선택을 따른다.
  useEffect(() => {
    const defaultOpen = window.matchMedia("(min-width: 768px)").matches;
    try {
      const saved = localStorage.getItem("calendarLegendOpen");
      setShowLegend(saved === null ? defaultOpen : saved === "1");
    } catch {
      setShowLegend(defaultOpen);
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

  // 뷰 모드 복원: 저장값 우선, 없으면 worker는 목록 뷰 기본(본인 근무만 보는 화면이라
  // 달력 격자보다 목록이 낫다). 그 외(모바일 포함)는 월이 기본이다 — 모바일 폭이라고
  // 자동으로 목록으로 바꾸지 않는다.
  useEffect(() => {
    try {
      const saved = localStorage.getItem("calendarViewMode");
      if (saved === "agenda" || saved === "month" || saved === "matrix") {
        setView(saved);
        return;
      }
    } catch { /* storage 불가 환경 무시 */ }
    if (isWorkerOnly) setView("agenda");
  }, [isWorkerOnly]);

  const changeView = (next: CalendarView) => {
    setView(next);
    try { localStorage.setItem("calendarViewMode", next); } catch { /* storage 불가 환경 무시 */ }
  };

  return {
    view, changeView, colorBy, toggleColorBy, showLegend, toggleLegend,
    showSummaryPanel, setSummaryPanelOpen, dragHintDismissed, dismissDragHint,
  };
}
