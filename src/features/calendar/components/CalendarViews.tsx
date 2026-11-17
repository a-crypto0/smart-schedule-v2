"use client";

import { format, isSameMonth, isToday } from "date-fns";
import dynamic from "next/dynamic";
import { Button } from "@/components/ui/Button";
import { AgendaView } from "@/features/calendar/components/AgendaView";
import { CalendarCell } from "@/features/calendar/components/CalendarCell";
import { CalendarPrintHeader, type PrintWorkerSummary } from "@/features/calendar/components/CalendarPrintHeader";
import { getDateBucket } from "@/features/calendar/components/helpers/calendarBuckets";
import type { ScheduleNameMode } from "@/features/calendar/components/helpers/scheduleDisplay";
import type { WorkerColor } from "@/features/calendar/components/helpers/workerColors";
import type { CalendarView } from "@/features/calendar/components/useCalendarPreferences";
import type { CalendarLayers, HouseCoachShift, Schedule, Todo } from "@/types";
import { WEEKDAY_LABELS } from "@/constants";

const MatrixView = dynamic(() => import("@/features/calendar/components/MatrixView").then((module) => module.MatrixView), { ssr: false });

interface CalendarViewsProps {
  view: CalendarView;
  year: number;
  month: number;
  monthPrefix: string;
  currentDate: Date;
  gridDates: Date[];
  isLoading: boolean;
  schedules: Schedule[];
  todos: Todo[];
  coachShifts: HouseCoachShift[];
  schedulesByDate: Map<string, Schedule[]>;
  todosByDate: Map<string, Todo[]>;
  coachShiftsByDate: Map<string, HouseCoachShift[]>;
  holidaySet: Set<string>;
  layers: CalendarLayers;
  isWorkerOnly: boolean;
  scheduleNameMode: ScheduleNameMode;
  workerColors?: Map<string, WorkerColor>;
  adjustedScheduleIds: Set<string>;
  /** 2인 동시 지원 표시가 있는데 짝이 없는 근무 id — 점선 `2인?`으로 그린다. */
  lonePairScheduleIds: Set<string>;
  todoColorByClient: boolean;
  todoClientColorMap: Map<string, number>;
  canWriteSelectedClient: boolean;
  /** 주거코치 근무는 관리자만 편집 가능 — true면 카드 클릭·드래그를 막고 조회만 허용한다. */
  coachReadOnly: boolean;
  /** 인쇄 제목 괄호 이름 — 대상자 1명이면 대상자명, 지원인력만 1명 선택했으면 지원인력명. */
  printTitleName?: string;
  /** 인쇄 헤더 우측에 작게 표시할 지원인력 본인 근무 요약(없으면 미표시). */
  printWorkerSummary?: PrintWorkerSummary;
  showClientPicker: boolean;
  hasClients: boolean;
  showAllClientsLabel: string;
  onPromptClientFilter: () => void;
  onShowAllClients: () => void;
  /** 일괄 작업을 위해 고른 날짜 — 월 뷰 셀 강조에 쓴다. */
  selectedDates?: Set<string>;
  /** 일괄 수정을 위해 고른 근무 id — 월 뷰 카드 강조에 쓴다. */
  selectedScheduleIds?: Set<string>;
  onDateClick: (date: string, x: number, y: number, modifiers: { shiftKey: boolean }) => void;
  onScheduleClick: (schedule: Schedule, modifiers?: { shiftKey: boolean; metaKey: boolean }) => void;
  onTodoClick: (todo: Todo) => void;
  onTodoToggle: (id: string, isDone: boolean) => void;
  onCoachShiftClick: (shift: HouseCoachShift) => void;
  /** 월 보기 날짜 칸의 "+" — 쓰기 권한이 없으면 넘기지 않는다. */
  onQuickAdd?: (date: string) => void;
}

export function CalendarViews({
  view,
  year,
  month,
  monthPrefix,
  currentDate,
  gridDates,
  isLoading,
  schedules,
  todos,
  coachShifts,
  schedulesByDate,
  todosByDate,
  coachShiftsByDate,
  holidaySet,
  layers,
  isWorkerOnly,
  scheduleNameMode,
  workerColors,
  adjustedScheduleIds,
  lonePairScheduleIds,
  todoColorByClient,
  todoClientColorMap,
  canWriteSelectedClient,
  coachReadOnly,
  printTitleName,
  printWorkerSummary,
  showClientPicker,
  hasClients,
  showAllClientsLabel,
  onPromptClientFilter,
  onShowAllClients,
  selectedDates,
  selectedScheduleIds,
  onDateClick,
  onScheduleClick,
  onTodoClick,
  onTodoToggle,
  onCoachShiftClick,
  onQuickAdd,
}: CalendarViewsProps) {
  if (view === "agenda") {
    return (
      <div className="flex-1 overflow-auto bg-background custom-scrollbar">
        <AgendaView
          year={year}
          month={month}
          monthPrefix={monthPrefix}
          isLoading={isLoading}
          schedules={schedules}
          todos={todos}
          coachShifts={coachShifts}
          holidaySet={holidaySet}
          layers={layers}
          isWorkerOnly={isWorkerOnly}
          nameMode={scheduleNameMode}
          workerColors={workerColors}
          adjustedScheduleIds={adjustedScheduleIds}
          lonePairScheduleIds={lonePairScheduleIds}
          readOnly={!canWriteSelectedClient}
          coachReadOnly={coachReadOnly}
          onScheduleClick={onScheduleClick}
          onTodoClick={onTodoClick}
          onTodoToggle={onTodoToggle}
          onCoachShiftClick={onCoachShiftClick}
        />
      </div>
    );
  }

  if (view === "matrix") {
    return (
      <div className="flex-1 overflow-auto bg-background custom-scrollbar">
        <MatrixView
          year={year}
          month={month}
          schedules={schedules.filter((schedule) => schedule.date.startsWith(monthPrefix))}
          holidaySet={holidaySet}
          readOnly={!canWriteSelectedClient}
          isLoading={isLoading}
          workerColors={workerColors}
          adjustedScheduleIds={adjustedScheduleIds}
          lonePairScheduleIds={lonePairScheduleIds}
          onScheduleClick={onScheduleClick}
        />
      </div>
    );
  }

  return (
    <div id="calendar-printable" className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden bg-background custom-scrollbar">
      <CalendarPrintHeader
        year={year}
        month={month}
        titleName={printTitleName}
        workerSummary={printWorkerSummary}
      />
      <div className="calendar-header-row sticky top-0 z-10 grid min-w-0 grid-cols-7 border-b border-border bg-muted/50">
        {/* calendar-weekday — 인쇄에서 요일 글자를 근무 카드의 이름·시간과 같은 크기·굵기·먹색으로
            올리는 훅(globals.css @media print + 인쇄 창 스타일). 화면 표시는 그대로다. */}
        {WEEKDAY_LABELS.map((day, index) => (
          <div key={day} className={`calendar-weekday py-2.5 text-center text-xs font-semibold ${index === 0 ? "text-red-500" : index === 6 ? "text-blue-500" : "text-muted-foreground"}`}>
            {day}
          </div>
        ))}
      </div>
      <div className="calendar-grid border-l border-border">
        {showClientPicker && (
          <div className="col-span-7 flex flex-col items-center justify-center px-4 py-20 text-center text-muted-foreground">
            <svg className="mb-4 size-16 opacity-30" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
            <p className="text-base font-semibold text-foreground">먼저 대상자를 선택하세요</p>
            <p className="mb-5 mt-1 text-sm text-muted-foreground">대상자를 선택하면 근무표가 표시되고 근무를 추가할 수 있습니다.</p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Button variant="primary" size="lg" onClick={onPromptClientFilter}>대상자 선택하기</Button>
              {hasClients && <Button variant="outline" size="lg" onClick={onShowAllClients}>{showAllClientsLabel}</Button>}
            </div>
          </div>
        )}
        {Array.from({ length: 6 }, (_, weekIndex) => gridDates.slice(weekIndex * 7, weekIndex * 7 + 7)).map((weekDates, weekIndex) => (
          <div key={weekIndex} className="calendar-week-row">
            {weekDates.map((date) => {
              const dateString = format(date, "yyyy-MM-dd");
              return (
                <CalendarCell
                  key={dateString}
                  date={dateString}
                  dayNumber={date.getDate()}
                  isCurrentMonth={isSameMonth(date, currentDate)}
                  isToday={isToday(date)}
                  isHoliday={holidaySet.has(dateString)}
                  schedules={getDateBucket(schedulesByDate, dateString)}
                  todos={getDateBucket(todosByDate, dateString)}
                  coachShifts={getDateBucket(coachShiftsByDate, dateString)}
                  layers={layers}
                  scheduleNameMode={scheduleNameMode}
                  workerColors={workerColors}
                  adjustedScheduleIds={adjustedScheduleIds}
                  lonePairScheduleIds={lonePairScheduleIds}
                  todoColorByClient={todoColorByClient}
                  todoClientColorMap={todoClientColorMap}
                  readOnly={!canWriteSelectedClient || !isSameMonth(date, currentDate)}
                  coachReadOnly={coachReadOnly}
                  isSelected={selectedDates?.has(dateString) ?? false}
                  selectedScheduleIds={selectedScheduleIds}
                  onDateClick={onDateClick}
                  onScheduleClick={onScheduleClick}
                  onTodoClick={onTodoClick}
                  onTodoToggle={onTodoToggle}
                  onCoachShiftClick={onCoachShiftClick}
                  onQuickAdd={onQuickAdd}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
