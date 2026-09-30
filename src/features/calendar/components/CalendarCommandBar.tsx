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
  onPrint: (format: "calendar" | "legacy") => void;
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
    // 모바일은 접히지 않는 한 줄이다 — 글씨 크기를 "아주 크게"(125%)로 놔도 3줄로 부풀지
    // 않고 안쪽에서 가로로 스크롤된다(페이지는 밀리지 않는다 — .calendar-root의 min-w-0).
    // ⚠️ 스크롤은 "더보기"를 뺀 안쪽 묶음에만 건다. overflow-x를 걸면 overflow-y가
    // visible에서 auto로 계산돼(CSS 규칙) 드롭다운 메뉴가 71px 줄 안에 잘린다.
    <div className="no-print relative z-20 flex min-w-0 flex-nowrap items-center gap-2 border-b border-border/80 bg-card/95 px-3 py-2 shadow-sm backdrop-blur-xl md:flex-wrap md:justify-between md:gap-3 md:px-5 md:py-3">
      <div className="flex min-w-0 flex-nowrap items-center gap-2 md:flex-wrap">
        <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-2 overflow-x-auto md:flex-none md:flex-wrap md:overflow-x-visible">
          {/* 지금 몇 월인지는 스크롤로 사라지면 안 된다 — 글씨를 "아주 크게"로 놓으면 줄이
              가로로 넘치므로, 모바일에서는 연월 묶음만 왼쪽에 고정하고 나머지가 그 아래로
              스크롤되게 한다. */}
          <div className="sticky left-0 z-10 flex shrink-0 items-center rounded-xl bg-secondary p-1 md:static">
            <Button variant="ghost" size="icon" onClick={onPreviousMonth} className="hover:bg-card" aria-label="이전 달">
              <CommandIcon path="M15 19l-7-7 7-7" />
            </Button>
            <h2 className="min-w-[3.25rem] px-1 text-center text-sm font-bold tracking-[-0.02em] text-foreground md:w-28 md:px-0 md:text-base">
              <span className="md:hidden">{year}.{month}</span>
              <span className="hidden md:inline">{year}년 {month}월</span>
            </h2>
            <Button variant="ghost" size="icon" onClick={onNextMonth} className="hover:bg-card" aria-label="다음 달">
              <CommandIcon path="M9 5l7 7-7 7" />
            </Button>
          </div>
          <Button variant="outline" size="sm" onClick={onToday} className="hidden shrink-0 md:inline-flex">오늘</Button>
          <div className="shrink-0"><CalendarViewSwitch value={view} onChange={onViewChange} isWorkerOnly={isWorkerOnly} /></div>
          <div className="mx-1 hidden h-6 w-px bg-border md:block" />
          {/* 근무 추가·실행 취소·현황은 모바일에서 "더보기" 안으로 들어간다 — 상단은 일정을
              읽는 데 필요한 것(연월·오늘·보기 방식)만 남긴다. */}
          {canWrite && (
            <Button variant="primary" size="sm" onClick={onAddSchedule} className="hidden md:inline-flex">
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
              className="hidden md:inline-flex"
            >
              <span className="mr-1"><CommandIcon path="M3 10h10a5 5 0 010 10h-3M3 10l4-4M3 10l4 4" /></span>
              실행 취소 ({undoCount})
            </Button>
          )}
        </div>{/* /가로 스크롤 묶음 — 여기부터는 잘리면 안 되는 것들 */}
        <div className="relative shrink-0">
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
              {/* 모바일에서는 버튼이 오른쪽 끝에 있어 left-0으로 열면 화면 밖으로 잘린다. */}
              <div role="menu" className="absolute right-0 top-full z-50 mt-1 w-56 max-w-[calc(100vw-1.5rem)] rounded-2xl border border-border bg-popover p-1.5 shadow-lg md:left-0 md:right-auto">
                {/* 모바일 전용 — 상단 툴바에서 내려온 것들. 데스크톱은 툴바에 그대로 있어
                    여기서는 감춘다(같은 동작이 두 군데 보이면 오히려 헷갈린다). */}
                <CalendarMenuItem className="md:hidden" label="오늘로" onClick={() => runMenuAction(onToday)} icon={<CommandIcon path="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />} />
                {canWrite && (
                  <CalendarMenuItem className="md:hidden" label="근무 추가" onClick={() => runMenuAction(onAddSchedule)} icon={<CommandIcon path="M12 4v16m8-8H4" />} />
                )}
                <CalendarMenuItem className="md:hidden" label="현황" active={summaryOpen} onClick={() => runMenuAction(onToggleSummary)} icon={<CommandIcon path="M5 21V11h4v10H5zm6 0V7h4v14h-4zm6 0V3h4v18h-4z" />} />
                {canWrite && undoCount > 0 && (
                  <CalendarMenuItem className="md:hidden" label={`실행 취소 (${undoCount})`} onClick={() => runMenuAction(onUndo)} icon={<CommandIcon path="M3 10h10a5 5 0 010 10h-3M3 10l4-4M3 10l4 4" />} />
                )}

                {/* 일괄 작업·시나리오·이달 삭제는 모바일에서 감춘다 — 모바일은 일정을 읽고
                    단건을 고치는 화면이고, 여러 건을 한 번에 바꾸는 작업은 화면이 좁아
                    결과를 확인하지 못한 채 저장하기 쉽다. */}
                {view === "month" && (canWriteSelectedClient || canWrite) && (
                  <p className="hidden px-3 pb-0.5 pt-1 text-xs font-medium text-muted-foreground md:block">일괄 작업</p>
                )}
                {view === "month" && canWriteSelectedClient && (
                  <>
                    <CalendarMenuItem className="hidden md:flex" label="패턴" onClick={() => runMenuAction(onOpenPattern)} icon={<CommandIcon path="M4 5h16v4H4V5zm0 8h8v7H4v-7zm12 0h4v7h-4v-7z" />} />
                    <CalendarMenuItem className="hidden md:flex" label="지난달 복사" onClick={() => runMenuAction(onOpenMonthCopy)} icon={<CommandIcon path="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />} />
                    <CalendarMenuItem className="hidden md:flex" label="자동 생성" onClick={() => runMenuAction(onOpenAutoRoster)} icon={<CommandIcon path="M13 10V3L4 14h7v7l9-11h-7z" />} />
                    <CalendarMenuItem className="hidden md:flex" label="바우처 제안" onClick={() => runMenuAction(onOpenVoucherFill)} icon={<CommandIcon path="M9 7h6m-6 4h6m-6 4h4M5 3h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2z" />} />
                    <CalendarMenuItem className="hidden md:flex" label="복사 모드" active={copyModeActive} onClick={onToggleCopyMode} icon={<CommandIcon path="M8 7v8a2 2 0 002 2h6M8 7V5a2 2 0 012-2h7l5 5v7a2 2 0 01-2 2h-2M8 7H6a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2v-2" />} />
                    <CalendarMenuItem className="hidden md:flex" label="범위 선택" active={selectionModeActive} onClick={onToggleSelectionMode} icon={<CommandIcon path="M4 4h6v6H4V4zm10 0h6v6h-6V4zM4 14h6v6H4v-6zm10 0h6v6h-6v-6z" />} />
                  </>
                )}
                {view === "month" && canWrite && (
                  <CalendarMenuItem className="hidden md:flex" label="가져오기" onClick={() => runMenuAction(onOpenImport)} icon={<CommandIcon path="M12 16V4m0 0L8 8m4-4l4 4M4 20h16" />} />
                )}
                {view === "month" && canWrite && (
                  <CalendarMenuItem className="hidden md:flex" label="시나리오 비교" onClick={() => runMenuAction(onOpenScenario)} icon={<CommandIcon path="M8 7h12M8 7l4-4M8 7l4 4m8 6H8m12 0l-4-4m4 4l-4 4" />} />
                )}
                <p className="px-3 pb-0.5 pt-1.5 text-xs font-medium text-muted-foreground">내보내기</p>
                {view === "month" && (
                  <>
                    <CalendarMenuItem label="인쇄 · 현재 달력" onClick={() => runMenuAction(() => onPrint("calendar"))} icon={<CommandIcon path="M7 17H5a2 2 0 01-2-2v-4a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2h-2M7 13h10v8H7v-8zm2-9h6v5H9V4z" />} />
                    <CalendarMenuItem label="인쇄 · 엑셀식 근무표" onClick={() => runMenuAction(() => onPrint("legacy"))} icon={<CommandIcon path="M3 4h18v16H3V4zm0 5h18M8 4v16m5-11v11m4-11v11" />} />
                  </>
                )}
                <CalendarMenuItem label="엑셀 저장" onClick={() => runMenuAction(onExportCsv)} icon={<CommandIcon path="M12 4v12m0 0l-4-4m4 4l4-4M4 20h16" />} />
                {view === "month" && canWriteSelectedClient && (
                  <>
                    <div className="my-1 hidden border-t border-border md:block" />
                    <CalendarMenuItem className="hidden md:flex" destructive label="이달 삭제" onClick={() => runMenuAction(onDeleteMonth)} icon={<CommandIcon path="M19 7l-1 14H6L5 7m5 4v6m4-6v6m1-10V4H9v3M4 7h16" />} />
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
        className={`hidden md:inline-flex ${summaryOpen ? "text-primary" : ""}`}
      >
        <span className="mr-1"><CommandIcon path="M5 21V11h4v10H5zm6 0V7h4v14h-4zm6 0V3h4v18h-4z" /></span>
        현황
      </Button>
    </div>
  );
}
