// src/features/calendar/components/CalendarCommandBar.tsx
"use client";

import { clsx } from "clsx";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { CalendarMenuItem } from "@/features/calendar/CalendarMenuItem";
import { CalendarViewSwitch } from "@/features/calendar/CalendarViewSwitch";
import {
  CommandIcon,
  CommandMenu,
  ExportMenuItems,
  FillMenuItems,
  MenuSectionLabel,
  MoreMenuItems,
  PRINT_FORMAT_LABELS,
  usePrintFormat,
  type CalendarPrintFormat,
  type FillMenuActions,
} from "@/features/calendar/components/CalendarCommandMenus";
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
  fillActions: FillMenuActions;
  onOpenScenario: () => void;
  onToggleCopyMode: () => void;
  onToggleSelectionMode: () => void;
  onPrint: (format: CalendarPrintFormat) => void;
  onExportCsv: () => void;
  onDeleteMonth: () => void;
  onToggleSummary: () => void;
}

type OpenMenu = "fill" | "print" | "more" | "mobile" | null;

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
  fillActions,
  onOpenScenario,
  onToggleCopyMode,
  onToggleSelectionMode,
  onPrint,
  onExportCsv,
  onDeleteMonth,
  onToggleSummary,
}: CalendarCommandBarProps) {
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [printFormat, rememberPrintFormat] = usePrintFormat();
  const closeMenu = () => setOpenMenu(null);
  const toggleMenu = (menu: Exclude<OpenMenu, null>) => setOpenMenu((current) => (current === menu ? null : menu));
  const run = (action: () => void) => {
    setOpenMenu(null);
    action();
  };
  const printAndRemember = (format: CalendarPrintFormat) => {
    rememberPrintFormat(format);
    onPrint(format);
  };

  const isMonth = view === "month";
  const showFill = isMonth && canWrite;
  const showEditModes = isMonth && canWriteSelectedClient;
  const showScenario = isMonth && canWrite;
  const showMonthDelete = isMonth && canWriteSelectedClient;

  return (
    // 모바일은 접히지 않는 한 줄이다 — 글씨 크기를 "아주 크게"(125%)로 놔도 3줄로 부풀지
    // 않고 안쪽에서 가로로 스크롤된다(페이지는 밀리지 않는다 — .calendar-root의 min-w-0).
    // ⚠️ 스크롤은 "더보기"를 뺀 안쪽 묶음에만 건다. overflow-x를 걸면 overflow-y가
    // visible에서 auto로 계산돼(CSS 규칙) 드롭다운 메뉴가 71px 줄 안에 잘린다.
    // 데스크톱은 두 묶음 상자를 풀어(md:contents) 항목이 한 줄에 흐르게 하고, 인쇄·기타·현황은
    // 오른쪽에 붙인다(md:ml-auto). 좁으면(현황 패널을 붙인 화면 등) 항목 단위로 줄바꿈된다 —
    // 묶음째로 넘기면 왼쪽 묶음이 줄어들지 않아 현황 패널 밑으로 빠져나갔다.
    <div className="no-print relative z-20 flex min-w-0 flex-nowrap items-center gap-2 border-b border-border/80 bg-card/95 px-3 py-2 shadow-sm backdrop-blur-xl md:flex-wrap md:gap-y-2 md:px-5 md:py-3">
      <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-2 overflow-x-auto md:contents">
        {/* 지금 몇 월인지는 스크롤로 사라지면 안 된다 — 글씨를 "아주 크게"로 놓으면 줄이
            가로로 넘치므로, 모바일에서는 연월 묶음만 왼쪽에 고정하고 나머지가 그 아래로
            스크롤되게 한다. */}
        <div className="sticky left-0 z-10 flex shrink-0 items-center rounded-xl bg-secondary p-1 md:static">
          <Button variant="ghost" size="icon" onClick={onPreviousMonth} className="hover:bg-card" aria-label="이전 달">
            <svg className="size-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
          </Button>
          <h2 className="min-w-[3.25rem] px-1 text-center text-sm font-bold tracking-[-0.02em] text-foreground md:w-28 md:px-0 md:text-base">
            <span className="md:hidden">{year}.{month}</span>
            <span className="hidden md:inline">{year}년 {month}월</span>
          </h2>
          <Button variant="ghost" size="icon" onClick={onNextMonth} className="hover:bg-card" aria-label="다음 달">
            <svg className="size-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
          </Button>
        </div>
        <Button variant="outline" size="sm" onClick={onToday} className="hidden shrink-0 md:inline-flex">오늘</Button>
        <div className="shrink-0"><CalendarViewSwitch value={view} onChange={onViewChange} isWorkerOnly={isWorkerOnly} /></div>

        {/* 작업 — 근무 추가·이달 채우기·실행 취소, 그리고 끌기/범위 선택 모드. 모바일은 일정을
            읽는 화면이라 여기 있는 것은 감추고(근무 추가·실행 취소는 "더보기"로), 여러 건을
            바꾸는 작업은 아예 두지 않는다 — 좁은 화면에서는 결과를 확인하지 못한 채 저장하기 쉽다. */}
        {canWrite && <div className="mx-1 hidden h-6 w-px bg-border md:block" />}
        {canWrite && (
          <Button variant="primary" size="sm" onClick={onAddSchedule} className="hidden md:inline-flex">
            <CommandIcon name="plus" />
            근무 추가
          </Button>
        )}
        {showFill && (
          <div className="relative hidden md:block">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => toggleMenu("fill")}
              aria-haspopup="menu"
              aria-expanded={openMenu === "fill"}
              className={openMenu === "fill" ? "ring-2 ring-inset ring-primary/40" : undefined}
            >
              <CommandIcon name="fill" />
              이달 채우기
              <CommandIcon name="chevron" className="size-3" />
            </Button>
            {openMenu === "fill" && (
              <CommandMenu label="이달 채우기" align="left" width="w-[22rem]" onClose={closeMenu}>
                <FillMenuItems canWriteSelectedClient={canWriteSelectedClient} canWrite={canWrite} month={month} run={run} actions={fillActions} />
              </CommandMenu>
            )}
          </div>
        )}
        {canWrite && undoCount > 0 && (
          <Button
            variant="secondary"
            size="sm"
            onClick={onUndo}
            disabled={undoing}
            aria-label={`실행 취소 (${undoCount})`}
            title="이번 세션에 수정한 근무·할일을 한 단계씩 이전 상태로 되돌립니다 (Ctrl+Z)"
            className="hidden md:inline-flex"
          >
            <CommandIcon name="undo" />
            <span className="hidden xl:inline">실행 취소</span>
            ({undoCount})
          </Button>
        )}
        {showEditModes && (
          <>
            <div className="mx-1 hidden h-6 w-px bg-border md:block" />
            {/* 모드는 메뉴 속 스위치가 아니라 늘 보이는 토글이다 — 켜져 있는지 달력에서 바로 보이고 한 번에 끈다. */}
            <div className="hidden items-center gap-1.5 md:flex" role="group" aria-label="끌어서 놓을 때">
              <span className="text-xs font-semibold text-muted-foreground">끌어서</span>
              <div className="flex items-center rounded-xl bg-secondary p-1">
                <ModeButton active={!copyModeActive} onClick={() => { if (copyModeActive) onToggleCopyMode(); }}>옮기기</ModeButton>
                <ModeButton
                  active={copyModeActive}
                  onClick={() => { if (!copyModeActive) onToggleCopyMode(); }}
                  title="근무를 끌어 놓을 때 옮기지 않고 복사합니다 (Ctrl을 누른 채 끌어도 복사)"
                >
                  복사
                </ModeButton>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={onToggleSelectionMode}
              aria-pressed={selectionModeActive}
              aria-label="범위 선택"
              title="날짜를 눌러 여러 날을 고른 뒤 한꺼번에 추가·수정합니다 (Shift+클릭으로도 고를 수 있어요)"
              className={clsx("hidden md:inline-flex", selectionModeActive && "border-primary bg-accent text-primary hover:bg-accent")}
            >
              <CommandIcon name="range" />
              {/* 좁은 데스크톱에서는 아이콘만 — 이름은 접근성 이름·툴팁으로 남는다. */}
              <span className="hidden xl:inline">범위 선택</span>
            </Button>
          </>
        )}
      </div>{/* /가로 스크롤 묶음 — 여기부터는 잘리면 안 되는 것들 */}

      <div className="flex shrink-0 items-center gap-2 md:contents">
        {isMonth ? (
          // 누르면 마지막에 쓴 형식으로 바로 인쇄한다. 형식을 바꿀 때만 ▾를 연다.
          // md:ml-auto — 줄이 바뀌어도 인쇄·기타·현황은 오른쪽 끝에 붙어 있다.
          <div className="relative hidden md:ml-auto md:flex">
            <Button
              variant="outline"
              size="sm"
              onClick={() => onPrint(printFormat)}
              aria-label={`인쇄 · ${PRINT_FORMAT_LABELS[printFormat]}`}
              title={`${PRINT_FORMAT_LABELS[printFormat]} — 마지막에 쓴 형식으로 인쇄합니다 (▾에서 형식을 바꿀 수 있어요)`}
              className="rounded-r-none"
            >
              <CommandIcon name="print" />
              인쇄
              {/* 형식 이름은 넓은 화면에서만 — 1440px에서 상단이 한 줄에 들어가게 한다. */}
              <span className="hidden text-muted-foreground 2xl:inline">· {printFormat === "legacy" ? "엑셀식" : "달력"}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => toggleMenu("print")}
              aria-haspopup="menu"
              aria-expanded={openMenu === "print"}
              aria-label="인쇄 형식 고르기"
              className="rounded-l-none border-l-0 px-2"
            >
              <CommandIcon name="chevron" className="size-3" />
            </Button>
            {openMenu === "print" && (
              <CommandMenu label="인쇄·저장" align="right" width="w-60" onClose={closeMenu}>
                <ExportMenuItems showPrint printFormat={printFormat} run={run} onPrint={printAndRemember} onExportCsv={onExportCsv} />
              </CommandMenu>
            )}
          </div>
        ) : (
          <Button variant="outline" size="sm" onClick={onExportCsv} className="hidden md:ml-auto md:inline-flex">
            <CommandIcon name="download" />
            엑셀 저장
          </Button>
        )}
        {(showScenario || showMonthDelete) && (
          <div className="relative hidden md:block">
            <Button
              variant="outline"
              size="sm"
              onClick={() => toggleMenu("more")}
              aria-haspopup="menu"
              aria-expanded={openMenu === "more"}
              aria-label="기타 작업"
              title="시나리오 비교·이달 근무 삭제"
              className="px-2"
            >
              <CommandIcon name="more" className="size-5" />
            </Button>
            {openMenu === "more" && (
              <CommandMenu label="기타 작업" align="right" width="w-72" onClose={closeMenu}>
                <MoreMenuItems showScenario={showScenario} showMonthDelete={showMonthDelete} run={run} onOpenScenario={onOpenScenario} onDeleteMonth={onDeleteMonth} />
              </CommandMenu>
            )}
          </div>
        )}
        <Button
          variant="secondary"
          size="sm"
          onClick={onToggleSummary}
          aria-pressed={summaryOpen}
          title="대상자별 바우처·한도 현황을 오른쪽에 표시합니다"
          className={`hidden md:inline-flex ${summaryOpen ? "text-primary" : ""}`}
        >
          <CommandIcon name="summary" />
          현황
        </Button>

        {/* 모바일 — 상단은 일정을 읽는 데 필요한 것(연월·보기 방식)만 두고 나머지는 여기로. */}
        <div className="relative md:hidden">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => toggleMenu("mobile")}
            aria-haspopup="menu"
            aria-expanded={openMenu === "mobile"}
            title="오늘로·근무 추가·현황·인쇄·엑셀 저장"
          >
            <CommandIcon name="menu" />
            더보기
          </Button>
          {openMenu === "mobile" && (
            // 버튼이 오른쪽 끝에 있어 left-0으로 열면 화면 밖으로 잘린다.
            <CommandMenu label="추가 작업 메뉴" align="right" width="w-56" onClose={closeMenu}>
              <CalendarMenuItem label="오늘로" onClick={() => run(onToday)} icon={<CommandIcon name="today" />} />
              {canWrite && <CalendarMenuItem label="근무 추가" onClick={() => run(onAddSchedule)} icon={<CommandIcon name="plus" />} />}
              <CalendarMenuItem label="현황" active={summaryOpen} onClick={() => run(onToggleSummary)} icon={<CommandIcon name="summary" />} />
              {canWrite && undoCount > 0 && (
                <CalendarMenuItem label={`실행 취소 (${undoCount})`} onClick={() => run(onUndo)} icon={<CommandIcon name="undo" />} />
              )}
              <MenuSectionLabel>내보내기</MenuSectionLabel>
              <ExportMenuItems showPrint={isMonth} run={run} onPrint={printAndRemember} onExportCsv={onExportCsv} />
            </CommandMenu>
          )}
        </div>
      </div>
    </div>
  );
}

function ModeButton({ active, onClick, title, children }: { active: boolean; onClick: () => void; title?: string; children: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={title}
      className={clsx(
        "min-h-7 rounded-lg px-2.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}
