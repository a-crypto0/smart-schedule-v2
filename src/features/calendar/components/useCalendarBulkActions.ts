// src/features/calendar/components/useCalendarBulkActions.ts
// "이달 채우기" 다섯 가지와 빈 달 안내 버튼이 함께 쓰는 여는 동작.
//
// 둘이 같은 함수를 써야 시나리오 모드 차단·대상자 미선택 안내가 한쪽에서만 빠지지 않는다.
"use client";
import { useMemo } from "react";
import toast from "react-hot-toast";
import type { FillMenuActions } from "@/features/calendar/components/CalendarCommandMenus";

type SetOpen = (open: boolean) => void;

export function useCalendarBulkActions({
  scenarioActive,
  blockInScenario,
  selectedClientCount,
  setShowMonthCopyPanel,
  setShowPatternPanel,
  setShowImportPanel,
  setShowVoucherFillPanel,
  setShowAutoRosterPanel,
}: {
  scenarioActive: boolean;
  blockInScenario: () => void;
  selectedClientCount: number;
  setShowMonthCopyPanel: SetOpen;
  setShowPatternPanel: SetOpen;
  setShowImportPanel: SetOpen;
  setShowVoucherFillPanel: SetOpen;
  setShowAutoRosterPanel: SetOpen;
}): FillMenuActions {
  return useMemo(() => {
    // 시나리오는 근무만 스냅샷으로 편집한다 — 일괄 작업은 실제 근무를 쓰므로 막는다.
    const open = (setOpen: SetOpen) => () => (scenarioActive ? blockInScenario() : setOpen(true));
    return {
      onMonthCopy: () => {
        if (scenarioActive) { blockInScenario(); return; }
        if (selectedClientCount === 0) { toast.error("대상자를 선택해주세요."); return; }
        setShowMonthCopyPanel(true);
      },
      onPattern: open(setShowPatternPanel),
      onImport: open(setShowImportPanel),
      onVoucherFill: open(setShowVoucherFillPanel),
      onAutoRoster: open(setShowAutoRosterPanel),
    };
  }, [
    scenarioActive, blockInScenario, selectedClientCount, setShowMonthCopyPanel,
    setShowPatternPanel, setShowImportPanel, setShowVoucherFillPanel, setShowAutoRosterPanel,
  ]);
}
