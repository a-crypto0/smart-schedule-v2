// src/features/calendar/components/useCalendarSelection.ts
// 월 뷰 날짜 셀의 다중 선택 — 엑셀식 shift+클릭 범위 선택과 Ctrl+Enter 일괄 열기.
//
// 선택 방법이 둘이다(사용자 확정):
//   ① shift+클릭 — 기준 날짜부터 클릭한 날짜까지 범위 선택(엑셀과 같음)
//   ② `범위 선택` 토글 — 켜두면 shift 없이 클릭만으로 누적 선택(복사 모드와 같은 방식,
//      shift를 누르기 어려운 태블릿·고령 사용자용)
//
// 여는 방법도 둘이다: Ctrl+Enter, 그리고 선택 바의 `일괄 작성`·`일괄 수정` 버튼.
"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  mergeDateRange,
  resolveDateRange,
  toggleDateSelection,
} from "@/features/calendar/components/helpers/dateSelection";
import { getMonthDates } from "@/features/calendar/components/helpers/matrix";

/** 셀 클릭 판정 결과 — "selected"면 선택으로 소비했고, "menu"면 종전 날짜 메뉴를 열어야 한다. */
export type DatePickOutcome = "selected" | "menu";

interface Options {
  year: number;
  /** 1~12 */
  month: number;
  /** 선택·일괄 저장을 쓸 수 있는지(담당 대상자 선택 + 쓰기 권한) */
  enabled: boolean;
  /** 모달이 열려 있으면 Ctrl+Enter를 무시한다(모달 안 입력과 충돌 방지) */
  isAnyModalOpen: boolean;
  /** Ctrl+Enter가 눌렸을 때 열 것 — 선택이 없으면 호출되지 않는다 */
  onBulkShortcut: () => void;
}

export function useCalendarSelection({ year, month, enabled, isAnyModalOpen, onBulkShortcut }: Options) {
  // 범위 선택의 기준 목록 — 이번 달 1일~말일(오름차순).
  const monthDates = useMemo(() => getMonthDates(year, month), [year, month]);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [anchorDate, setAnchorDate] = useState<string | null>(null);

  // 달을 넘기면 이전 달 날짜가 선택에 남아 있으면 안 된다(저장 범위가 조용히 넓어진다).
  useEffect(() => {
    setSelectedDates([]);
    setAnchorDate(null);
  }, [year, month]);

  // 권한이 사라지면(대상자 선택 해제 등) 선택도 정리한다.
  useEffect(() => {
    if (enabled) return;
    setSelectionMode(false);
    setSelectedDates([]);
    setAnchorDate(null);
  }, [enabled]);

  const clearSelection = useCallback(() => {
    setSelectedDates([]);
    setAnchorDate(null);
  }, []);

  const toggleSelectionMode = useCallback(() => {
    setSelectionMode((on) => {
      // 끌 때는 선택도 비운다 — 보이지 않는 선택이 남아 있으면 다음 저장이 놀랍게 커진다.
      if (on) clearSelection();
      return !on;
    });
  }, [clearSelection]);

  /**
   * 날짜 셀 클릭 처리. 선택으로 소비했으면 "selected", 아니면 "menu"를 돌려준다.
   * shift+클릭은 `범위 선택` 토글이 꺼져 있어도 동작한다(엑셀 습관을 그대로 쓰게).
   */
  const pickDate = useCallback(
    (date: string, modifiers: { shiftKey: boolean }): DatePickOutcome => {
      if (!enabled) return "menu";
      if (modifiers.shiftKey && anchorDate) {
        setSelectedDates((prev) => mergeDateRange(prev, resolveDateRange(anchorDate, date, monthDates)));
        return "selected";
      }
      if (modifiers.shiftKey || selectionMode) {
        setSelectedDates((prev) => toggleDateSelection(prev, date));
        setAnchorDate(date);
        return "selected";
      }
      // 평소 클릭은 종전대로 날짜 메뉴를 연다. 다음 shift+클릭의 기준점만 기억해 둔다.
      setAnchorDate(date);
      return "menu";
    },
    [enabled, anchorDate, selectionMode, monthDates],
  );

  const selectedDateSet = useMemo(() => new Set(selectedDates), [selectedDates]);

  // Ctrl+Enter(⌘Enter) — 입력 중이거나 모달이 열려 있으면 무시(useUndoStack의 Ctrl+Z와 같은 가드).
  useEffect(() => {
    if (!enabled || selectedDates.length === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      if (e.key !== "Enter") return;
      if (isAnyModalOpen) return;
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      e.preventDefault();
      onBulkShortcut();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled, selectedDates.length, isAnyModalOpen, onBulkShortcut]);

  return {
    selectionMode,
    toggleSelectionMode,
    selectedDates,
    selectedDateSet,
    pickDate,
    clearSelection,
  };
}
