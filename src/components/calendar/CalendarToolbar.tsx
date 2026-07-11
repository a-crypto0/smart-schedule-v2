// src/components/calendar/CalendarToolbar.tsx
// UnifiedCalendar 상단 툴바(월 이동·뷰 전환·추가/패턴/복사/바우처/가져오기·현황·인쇄·
// 엑셀·복사모드·이달삭제·필터·레이어·범례·인력색·도움말)를 분리한 프레젠테이션 컴포넌트.
// 상태/핸들러는 모두 UnifiedCalendar가 소유하고 props로 전달한다(로직 없음, JSX만).
"use client";
import { Button } from "@/components/ui/Button";
import { MultiSelectFilter } from "./MultiSelectFilter";
import type { CalendarColorBy, CalendarView } from "./useCalendarPreferences";
import type { CalendarLayers, Client, Worker } from "@/types";

export interface CalendarToolbarProps {
  year: number;
  month: number;
  prevMonth: () => void;
  nextMonth: () => void;
  goToday: () => void;
  view: CalendarView;
  changeView: (next: CalendarView) => void;
  isWorkerOnly: boolean;
  canWrite: boolean;
  canWriteSelectedClient: boolean;
  handleAddSchedule: () => void;
  undoStackLength: number;
  handleUndo: () => void;
  undoing: boolean;
  setShowPatternPanel: (open: boolean) => void;
  setShowVoucherFillPanel: (open: boolean) => void;
  setShowImportPanel: (open: boolean) => void;
  showSummaryPanel: boolean;
  setSummaryPanelOpen: (open: boolean) => void;
  handlePrintExport: () => void;
  handleCsvExport: () => void;
  copyToggle: boolean;
  setCopyToggle: React.Dispatch<React.SetStateAction<boolean>>;
  handleMonthDelete: () => void;
  clients: Client[];
  filterClients: string[];
  setFilterClients: (ids: string[]) => void;
  clientFilterOpenSignal: number;
  canReadAllClients: boolean;
  allWorkers: Worker[];
  filterWorkers: string[];
  setFilterWorkers: (ids: string[]) => void;
  layers: CalendarLayers;
  setLayers: React.Dispatch<React.SetStateAction<CalendarLayers>>;
  toggleLegend: () => void;
  showLegend: boolean;
  toggleColorBy: () => void;
  colorBy: CalendarColorBy;
  setShowGlossary: (open: boolean) => void;
  onMonthCopyClick: () => void;
}

export function CalendarToolbar({
  year, month, prevMonth, nextMonth, goToday, view, changeView, isWorkerOnly,
  canWrite, canWriteSelectedClient, handleAddSchedule, undoStackLength, handleUndo, undoing,
  setShowPatternPanel, onMonthCopyClick, setShowVoucherFillPanel, setShowImportPanel,
  showSummaryPanel, setSummaryPanelOpen, handlePrintExport, handleCsvExport,
  copyToggle, setCopyToggle, handleMonthDelete, clients, filterClients, setFilterClients,
  clientFilterOpenSignal, canReadAllClients, allWorkers, filterWorkers, setFilterWorkers,
  layers, setLayers, toggleLegend, showLegend, toggleColorBy, colorBy, setShowGlossary,
}: CalendarToolbarProps) {
  return (
      <div className="no-print flex items-center justify-between px-4 py-3 bg-card border-b border-border flex-wrap gap-3">
        {/* Left: Navigation */}
        <div className="flex items-center gap-2">
          <div className="flex items-center bg-secondary rounded-lg p-0.5">
            <Button variant="ghost" size="icon" onClick={prevMonth} className="hover:bg-card">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </Button>
            <h2 className="text-base font-semibold w-28 text-center text-foreground">
              {year}년 {month}월
            </h2>
            <Button variant="ghost" size="icon" onClick={nextMonth} className="hover:bg-card">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </Button>
          </div>
          <Button variant="outline" size="sm" onClick={goToday}>오늘</Button>
          <div className="flex items-center bg-secondary rounded-lg p-0.5">
            <button
              onClick={() => changeView("month")}
              className={`h-8 px-3 rounded-md text-xs font-medium transition-colors ${
                view === "month" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              월
            </button>
            <button
              onClick={() => changeView("agenda")}
              className={`h-8 px-3 rounded-md text-xs font-medium transition-colors ${
                view === "agenda" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              목록
            </button>
            {!isWorkerOnly && (
              <button
                onClick={() => changeView("matrix")}
                title="행=사람, 열=날짜의 엑셀식 표로 봅니다"
                className={`h-8 px-3 rounded-md text-xs font-medium transition-colors ${
                  view === "matrix" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                표
              </button>
            )}
          </div>
          <div className="h-6 w-px bg-border mx-1" />
          {canWrite && (
            <Button variant="primary" size="sm" onClick={handleAddSchedule}>
              <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              근무 추가
            </Button>
          )}
          {canWrite && undoStackLength > 0 && (
            <Button
              variant="secondary"
              size="sm"
              onClick={handleUndo}
              disabled={undoing}
              title="이번 세션에 수정한 근무·할일을 한 단계씩 이전 상태로 되돌립니다 (Ctrl+Z)"
            >
              <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a5 5 0 010 10h-3M3 10l4-4M3 10l4 4" />
              </svg>
              실행 취소 ({undoStackLength})
            </Button>
          )}
          {view === "month" && canWriteSelectedClient && (
            <Button variant="secondary" size="sm" onClick={() => setShowPatternPanel(true)}>
              <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 5a1 1 0 011-1h14a1 1 0 011 1v2a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM4 13a1 1 0 011-1h6a1 1 0 011 1v6a1 1 0 01-1 1H5a1 1 0 01-1-1v-6zM16 13a1 1 0 011-1h2a1 1 0 011 1v6a1 1 0 01-1 1h-2a1 1 0 01-1-1v-6z" />
              </svg>
              패턴
            </Button>
          )}
          {view === "month" && canWriteSelectedClient && (
            <Button
              variant="secondary"
              size="sm"
              title="지난달 근무를 같은 주차·요일로 이번 달에 복사합니다"
              onClick={onMonthCopyClick}
            >
              <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
              </svg>
              지난달 복사
            </Button>
          )}
          {view === "month" && canWriteSelectedClient && (
            <Button
              variant="secondary"
              size="sm"
              title="현재 근무표를 바우처(활동지원 시간·장기요양 금액)와 대조해 부족·잔여를 계산하고, 과거 조정 이력대로 근무 추가/축소를 제안합니다"
              onClick={() => setShowVoucherFillPanel(true)}
            >
              <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 7h6m-6 4h6m-6 4h4M5 3h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2z" />
              </svg>
              바우처 제안
            </Button>
          )}
          {view === "month" && canWrite && (
            <Button
              variant="secondary"
              size="sm"
              title="엑셀에서 만든 근무표 CSV를 한 번에 등록합니다"
              onClick={() => setShowImportPanel(true)}
            >
              <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 16V4m0 0L8 8m4-4l4 4M4 20h16" />
              </svg>
              가져오기
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setSummaryPanelOpen(!showSummaryPanel)}
            aria-pressed={showSummaryPanel}
            title="대상자별 바우처·한도 현황을 오른쪽에 표시합니다"
            className={showSummaryPanel ? "text-primary" : ""}
          >
            <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
            </svg>
            현황
          </Button>
          {view === "month" && (
            <Button variant="secondary" size="sm" onClick={handlePrintExport}>
              <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
              </svg>
              인쇄
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={handleCsvExport} title="현재 화면의 근무를 엑셀에서 열 수 있는 CSV 파일로 저장합니다">
            <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v12m0 0l-4-4m4 4l4-4M4 20h16" />
            </svg>
            엑셀 저장
          </Button>
          {view === "month" && canWriteSelectedClient && (
            <Button
              variant={copyToggle ? "primary" : "secondary"}
              size="sm"
              onClick={() => setCopyToggle((v) => !v)}
              aria-pressed={copyToggle}
              title="켜고 근무 카드를 다른 날짜로 끌면 복사됩니다 (터치 지원)"
            >
              <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7v8a2 2 0 002 2h6M8 7V5a2 2 0 012-2h4.586a1 1 0 01.707.293l4.414 4.414a1 1 0 01.293.707V15a2 2 0 01-2 2h-2M8 7H6a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2v-2" />
              </svg>
              복사 모드{copyToggle ? " 켜짐" : ""}
            </Button>
          )}
          {view === "month" && canWriteSelectedClient && (
            <Button variant="ghost" size="sm" onClick={handleMonthDelete} className="text-destructive hover:text-destructive hover:bg-destructive/10">
              <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
              이달 삭제
            </Button>
          )}
        </div>

        {/* Right: Filters */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* 대상자 필터 — 검색해서 체크(다중 선택) */}
          {!isWorkerOnly && (
            <MultiSelectFilter
              label="대상자"
              items={clients}
              selectedIds={filterClients}
              onChange={setFilterClients}
              placeholder="대상자 검색"
              className="w-40"
              openSignal={clientFilterOpenSignal}
            />
          )}
          {/* 지원인력 필터 — 검색해서 체크(다중 선택) */}
          {canReadAllClients && (
            <MultiSelectFilter
              label="지원인력"
              items={allWorkers}
              selectedIds={filterWorkers}
              onChange={setFilterWorkers}
              placeholder="지원인력 검색"
              className="w-40"
            />
          )}

          {/* Layer toggles */}
          <div className="flex items-center gap-2 pl-2 border-l border-border">
            <label className="flex items-center gap-1.5 text-xs cursor-pointer text-muted-foreground hover:text-foreground transition-colors">
              <input type="checkbox" checked={layers.schedule} onChange={(e) => setLayers((l) => ({ ...l, schedule: e.target.checked }))} className="w-3.5 h-3.5 rounded accent-primary" />
              <span className="w-2 h-2 rounded-full bg-primary" />
              근무
            </label>
            <label className="flex items-center gap-1.5 text-xs cursor-pointer text-muted-foreground hover:text-foreground transition-colors">
              <input type="checkbox" checked={layers.todo} onChange={(e) => setLayers((l) => ({ ...l, todo: e.target.checked }))} className="w-3.5 h-3.5 rounded accent-amber-500" />
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              할 일
            </label>
            <label className="flex items-center gap-1.5 text-xs cursor-pointer text-muted-foreground hover:text-foreground transition-colors">
              <input type="checkbox" checked={layers.coach} onChange={(e) => setLayers((l) => ({ ...l, coach: e.target.checked }))} className="w-3.5 h-3.5 rounded accent-purple-600" />
              <span className="w-2 h-2 rounded-full bg-purple-500" />
              주거코치
            </label>
          </div>

          <Button
            variant="ghost"
            size="sm"
            onClick={toggleLegend}
            className={showLegend ? "text-primary" : "text-muted-foreground"}
          >
            범례
          </Button>
          {!isWorkerOnly && (
            <Button
              variant="ghost"
              size="sm"
              onClick={toggleColorBy}
              aria-pressed={colorBy === "worker"}
              title="근무 카드를 지원인력별 색으로 표시"
              className={colorBy === "worker" ? "text-primary" : "text-muted-foreground"}
            >
              인력색
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowGlossary(true)}
            className="text-muted-foreground"
          >
            <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            도움말
          </Button>
        </div>
      </div>
  );
}
