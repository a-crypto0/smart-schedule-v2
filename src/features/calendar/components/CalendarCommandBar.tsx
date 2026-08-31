"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { CalendarMenuItem } from "@/features/calendar/CalendarMenuItem";
import { CalendarViewSwitch } from "@/features/calendar/CalendarViewSwitch";
import type { CalendarView } from "@/features/calendar/components/useCalendarPreferences";

interface CalendarCommandBarProps {
  year: number;
  month: number;
  view: CalendarView;
  isWorkerOnly: boolean;
  canWrite: boolean;
  canWriteSelectedClient: boolean;
  undoCount: number;
  undoing: boolean;
  copyModeActive: boolean;
  selectionModeActive: boolean;
  summaryOpen: boolean;
  onPreviousMonth: () => void;
  onNextMonth: () => void;
  onToday: () => void;
  onViewChange: (view: CalendarView) => void;
  onAddSchedule: () => void;
  onUndo: () => void;
  onOpenPattern: () => void;
  onOpenMonthCopy: () => void;
  onOpenVoucherFill: () => void;
  onOpenAutoRoster: () => void;
  onOpenImport: () => void;
  onOpenScenario: () => void;
  onToggleCopyMode: () => void;
  onToggleSelectionMode: () => void;
  onPrint: () => void;
  onExportCsv: () => void;
  onDeleteMonth: () => void;
  onToggleSummary: () => void;
}

function CommandIcon({ path }: { path: string }) {
  return (
    <svg className="size-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={path} />
    </svg>
  );
}

export function CalendarCommandBar({
  year,
  month,
  view,
  isWorkerOnly,
  canWrite,
  canWriteSelectedClient,
  undoCount,
  undoing,
  copyModeActive,
  selectionModeActive,
  summaryOpen,
  onPreviousMonth,
  onNextMonth,
  onToday,
  onViewChange,
  onAddSchedule,
  onUndo,
  onOpenPattern,
  onOpenMonthCopy,
  onOpenVoucherFill,
  onOpenAutoRoster,
  onOpenImport,
  onOpenScenario,
  onToggleCopyMode,
  onToggleSelectionMode,
  onPrint,
  onExportCsv,
  onDeleteMonth,
  onToggleSummary,
}: CalendarCommandBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const runMenuAction = (action: () => void) => {
    setMenuOpen(false);
    action();
  };

  return (
    <div className="no-print relative z-20 flex flex-wrap items-center justify-between gap-3 border-b border-border/80 bg-card/95 px-3 py-3 shadow-sm backdrop-blur-xl sm:px-5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-xl bg-secondary p-1">
          <Button variant="ghost" size="icon" onClick={onPreviousMonth} className="hover:bg-card" aria-label="이전 달">
            <CommandIcon path="M15 19l-7-7 7-7" />
          </Button>
          <h2 className="w-28 text-center text-base font-bold tracking-[-0.02em] text-foreground">
            {year}년 {month}월
          </h2>
          <Button variant="ghost" size="icon" onClick={onNextMonth} className="hover:bg-card" aria-label="다음 달">
            <CommandIcon path="M9 5l7 7-7 7" />
          </Button>
        </div>
        <Button variant="outline" size="sm" onClick={onToday}>오늘</Button>
        <CalendarViewSwitch value={view} onChange={onViewChange} isWorkerOnly={isWorkerOnly} />
        <div className="mx-1 h-6 w-px bg-border" />
        {canWrite && (
          <Button variant="primary" size="sm" onClick={onAddSchedule}>
            <span className="mr-1"><CommandIcon path="M12 4v16m8-8H4" /></span>
            근무 추가
          </Button>
        )}
        {canWrite && undoCount > 0 && (
          <Button
            variant="secondary"
            size="sm"
            onClick={onUndo}
            disabled={undoing}
            title="이번 세션에 수정한 근무·할일을 한 단계씩 이전 상태로 되돌립니다 (Ctrl+Z)"
          >
            <span className="mr-1"><CommandIcon path="M3 10h10a5 5 0 010 10h-3M3 10l4-4M3 10l4 4" /></span>
            실행 취소 ({undoCount})
          </Button>
        )}
        <div className="relative">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setMenuOpen((open) => !open)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            title="패턴·복사·범위 선택·가져오기·인쇄·엑셀 저장 등 추가 작업"
          >
            <span className="mr-1"><CommandIcon path="M4 6h16M4 12h16M4 18h16" /></span>
            더보기
            <svg className="ml-1 size-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </Button>
          {menuOpen && (
            <>
              <button type="button" className="fixed inset-0 z-40 cursor-default" aria-label="추가 작업 메뉴 닫기" onClick={() => setMenuOpen(false)} />
              <div role="menu" className="absolute left-0 top-full z-50 mt-1 w-56 rounded-2xl border border-border bg-popover p-1.5 shadow-lg">
                {view === "month" && (canWriteSelectedClient || canWrite) && (
                  <p className="px-3 pb-0.5 pt-1 text-xs font-medium text-muted-foreground">일괄 작업</p>
                )}
                {view === "month" && canWriteSelectedClient && (
                  <>
                    <CalendarMenuItem label="패턴" onClick={() => runMenuAction(onOpenPattern)} icon={<CommandIcon path="M4 5h16v4H4V5zm0 8h8v7H4v-7zm12 0h4v7h-4v-7z" />} />
                    <CalendarMenuItem label="지난달 복사" onClick={() => runMenuAction(onOpenMonthCopy)} icon={<CommandIcon path="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />} />
                    <CalendarMenuItem label="자동 생성" onClick={() => runMenuAction(onOpenAutoRoster)} icon={<CommandIcon path="M13 10V3L4 14h7v7l9-11h-7z" />} />
                    <CalendarMenuItem label="바우처 제안" onClick={() => runMenuAction(onOpenVoucherFill)} icon={<CommandIcon path="M9 7h6m-6 4h6m-6 4h4M5 3h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2z" />} />
                    <CalendarMenuItem label="복사 모드" active={copyModeActive} onClick={onToggleCopyMode} icon={<CommandIcon path="M8 7v8a2 2 0 002 2h6M8 7V5a2 2 0 012-2h7l5 5v7a2 2 0 01-2 2h-2M8 7H6a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2v-2" />} />
                    <CalendarMenuItem label="범위 선택" active={selectionModeActive} onClick={onToggleSelectionMode} icon={<CommandIcon path="M4 4h6v6H4V4zm10 0h6v6h-6V4zM4 14h6v6H4v-6zm10 0h6v6h-6v-6z" />} />
                  </>
                )}
                {view === "month" && canWrite && (
                  <CalendarMenuItem label="가져오기" onClick={() => runMenuAction(onOpenImport)} icon={<CommandIcon path="M12 16V4m0 0L8 8m4-4l4 4M4 20h16" />} />
                )}
                {view === "month" && canWrite && (
                  <CalendarMenuItem label="시나리오 비교" onClick={() => runMenuAction(onOpenScenario)} icon={<CommandIcon path="M8 7h12M8 7l4-4M8 7l4 4m8 6H8m12 0l-4-4m4 4l-4 4" />} />
                )}
                <p className="px-3 pb-0.5 pt-1.5 text-xs font-medium text-muted-foreground">내보내기</p>
                {view === "month" && (
                  <CalendarMenuItem label="인쇄" onClick={() => runMenuAction(onPrint)} icon={<CommandIcon path="M7 17H5a2 2 0 01-2-2v-4a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2h-2M7 13h10v8H7v-8zm2-9h6v5H9V4z" />} />
                )}
                <CalendarMenuItem label="엑셀 저장" onClick={() => runMenuAction(onExportCsv)} icon={<CommandIcon path="M12 4v12m0 0l-4-4m4 4l4-4M4 20h16" />} />
                {view === "month" && canWriteSelectedClient && (
                  <>
                    <div className="my-1 border-t border-border" />
                    <CalendarMenuItem destructive label="이달 삭제" onClick={() => runMenuAction(onDeleteMonth)} icon={<CommandIcon path="M19 7l-1 14H6L5 7m5 4v6m4-6v6m1-10V4H9v3M4 7h16" />} />
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <Button
        variant="secondary"
        size="sm"
        onClick={onToggleSummary}
        aria-pressed={summaryOpen}
        title="대상자별 바우처·한도 현황을 오른쪽에 표시합니다"
        className={summaryOpen ? "text-primary" : ""}
      >
        <span className="mr-1"><CommandIcon path="M5 21V11h4v10H5zm6 0V7h4v14h-4zm6 0V3h4v18h-4z" /></span>
        현황
      </Button>
    </div>
  );
}
