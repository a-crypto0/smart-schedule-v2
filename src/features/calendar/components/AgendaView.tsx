// src/features/calendar/components/AgendaView.tsx
// 아젠다(목록) 뷰 — 모바일·고령 사용자를 위한 큰 글씨/터치 타깃의 날짜별 일정 목록.
// 자체 구독 없이 UnifiedCalendar의 필터 결과를 그대로 받아 표시한다.
"use client";
import { useEffect, useMemo, useRef } from "react";
import { format } from "date-fns";
import { ko } from "date-fns/locale";
import { buildAgendaDays } from "@/features/calendar/components/helpers/agenda";
import { findNextShift } from "@/domain/schedule/nextShift";
import { getScheduleDisplayName, type ScheduleNameMode } from "@/features/calendar/components/helpers/scheduleDisplay";
import { HOUSE_COACH_DAY_TYPE_LABELS, SERVICE_ABBR } from "@/constants";
import { getCalendarDisplayBonusHours, getCalendarDisplayHours } from "@/domain/schedule/workHoursDisplay";
import { resolveScheduleCardColors, type WorkerColor } from "@/features/calendar/components/helpers/workerColors";
import { PairSupportBadge } from "@/features/calendar/components/cards/PairSupportBadge";
import { isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import { Skeleton } from "@/components/ui/Skeleton";
import type { Schedule, Todo, HouseCoachShift, CalendarLayers } from "@/types";
import { round1 } from "@/domain/shared/rounding";

interface Props {
  year: number;
  month: number;
  monthPrefix: string;
  isLoading?: boolean;
  schedules: Schedule[];
  todos: Todo[];
  coachShifts: HouseCoachShift[];
  holidaySet: Set<string>;
  layers: CalendarLayers;
  isWorkerOnly: boolean;
  nameMode: ScheduleNameMode;
  workerColors?: Map<string, WorkerColor>;
  adjustedScheduleIds?: Set<string>;
  lonePairScheduleIds?: Set<string>;
  readOnly?: boolean;
  /** 주거코치 근무는 관리자만 편집 — true면 코치 항목 클릭을 막는다. */
  coachReadOnly?: boolean;
  onScheduleClick: (s: Schedule) => void;
  onTodoClick: (t: Todo) => void;
  onTodoToggle: (id: string, isDone: boolean) => void;
  onCoachShiftClick: (s: HouseCoachShift) => void;
}

function dayHeaderColor(date: string, isHoliday: boolean): string {
  const dow = new Date(date + "T00:00:00").getDay();
  if (dow === 0 || isHoliday) return "text-red-500";
  if (dow === 6) return "text-blue-500";
  return "text-foreground";
}

function formatDayHeader(date: string): string {
  return format(new Date(date + "T00:00:00"), "M월 d일 EEEE", { locale: ko });
}

export function AgendaView({
  year, month, monthPrefix, isLoading = false, schedules, todos, coachShifts, holidaySet,
  layers, isWorkerOnly, nameMode, workerColors, adjustedScheduleIds, lonePairScheduleIds, readOnly = false,
  coachReadOnly = false,
  onScheduleClick, onTodoClick, onTodoToggle, onCoachShiftClick,
}: Props) {
  const todayStr = format(new Date(), "yyyy-MM-dd");
  const todayRef = useRef<HTMLDivElement | null>(null);

  const days = useMemo(
    () => buildAgendaDays(
      monthPrefix,
      layers.schedule ? schedules : [],
      layers.todo ? todos : [],
      layers.coach ? coachShifts : [],
      { alwaysInclude: todayStr },
    ),
    [monthPrefix, schedules, todos, coachShifts, layers, todayStr],
  );

  const nextShift = useMemo(
    () => (isWorkerOnly ? findNextShift(schedules, todayStr, format(new Date(), "HH:mm")) : undefined),
    [isWorkerOnly, schedules, todayStr],
  );
  const todayShiftCount = useMemo(
    () => schedules.filter((s) => s.date === todayStr && !s.isPublicHolidaySession).length,
    [schedules, todayStr],
  );

  // 이번 달 진입 시 오늘 섹션으로 스크롤
  useEffect(() => {
    todayRef.current?.scrollIntoView({ block: "start" });
  }, [monthPrefix]);

  const hasAnyItem = days.some(
    (d) => d.schedules.length > 0 || d.todos.length > 0 || d.coachShifts.length > 0,
  );

  // 초기 로드 중에는 빈 상태 대신 스켈레톤 — "빈 화면 = 일정 없음?" 모호함 방지
  if (isLoading) {
    return (
      <div className="max-w-2xl mx-auto px-3 py-4 space-y-4">
        {isWorkerOnly && <Skeleton className="h-24 rounded-xl" />}
        <Skeleton className="h-28 rounded-xl" />
        <Skeleton className="h-28 rounded-xl" />
        <Skeleton className="h-28 rounded-xl" />
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto px-3 py-4 space-y-4">
      {/* 지원인력 전용: 오늘/다음 근무 강조 카드 */}
      {isWorkerOnly && (
        <div className="rounded-xl border border-primary/30 bg-primary/5 px-4 py-3.5">
          <p className="text-sm font-semibold text-primary">
            오늘 근무 {todayShiftCount}건
          </p>
          {nextShift ? (
            <>
              <p className="text-xl font-bold text-foreground mt-1 leading-snug">
                {formatDayHeader(nextShift.date)} {nextShift.startTime}–{nextShift.endTime}
              </p>
              <p className="text-base text-slate-600 mt-0.5">
                {nextShift.clientName} · {nextShift.service}
              </p>
            </>
          ) : (
            <p className="text-base text-muted-foreground mt-1">이번 달 남은 근무가 없습니다</p>
          )}
        </div>
      )}

      {!hasAnyItem && (
        <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
          <svg className="w-14 h-14 mb-3 opacity-30" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>
          <p className="text-base font-medium">{year}년 {month}월에 표시할 일정이 없습니다</p>
        </div>
      )}

      {days.map(({ date, schedules: daySchedules, todos: dayTodos, coachShifts: dayShifts }) => {
        const isToday = date === todayStr;
        const isEmpty = daySchedules.length === 0 && dayTodos.length === 0 && dayShifts.length === 0;
        if (isEmpty && !isToday) return null;

        return (
          <div
            key={date}
            ref={isToday ? todayRef : undefined}
            className={`rounded-xl border p-3 scroll-mt-2 ${
              isToday ? "border-primary/50 ring-1 ring-primary/30 bg-card" : "border-border bg-card"
            }`}
          >
            <div className="flex items-center gap-2 mb-2">
              <span className={`text-base font-bold ${dayHeaderColor(date, holidaySet.has(date))}`}>
                {formatDayHeader(date)}
              </span>
              {isToday && (
                <span className="bg-primary text-primary-foreground text-xs font-bold px-2 py-0.5 rounded-full">
                  오늘
                </span>
              )}
            </div>

            {isEmpty && (
              <p className="text-sm text-muted-foreground py-1">일정이 없습니다</p>
            )}

            <div className="space-y-2">
              {daySchedules.map((s) => {
                const isVacant = isVacantWorkerId(s.workerId);
                const colors = resolveScheduleCardColors(s.service, s.workerId, workerColors);
                const { primary, secondary } = getScheduleDisplayName(s, nameMode);
                const isAdjusted = adjustedScheduleIds?.has(s.id) ?? false;
                return (
                  <button
                    key={s.id}
                    onClick={readOnly ? undefined : () => onScheduleClick(s)}
                    disabled={readOnly}
                    className={`w-full text-left rounded-lg ${isAdjusted ? "border-2 border-slate-800" : "border"} border-l-4 px-3 py-3 min-h-[56px] ${isVacant ? "border-dashed border-warning bg-warning/10" : colors.cardClassName} transition-all duration-150 ${readOnly ? "" : "hover:brightness-[0.97]"}`}
                    style={{
                      ...(isVacant ? {} : colors.cardStyle),
                      ...(isAdjusted ? { borderColor: "hsl(var(--foreground))" } : {}),
                      borderLeftColor: isVacant ? "hsl(var(--warning))" : colors.accent,
                    }}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="text-lg font-bold text-foreground whitespace-nowrap leading-none">
                        {s.startTime}<span className="text-slate-400">–</span>{s.endTime}
                      </span>
                      <span className={`${colors.badgeClassName} px-1.5 py-0.5 rounded text-xs font-bold shrink-0`} style={colors.badgeStyle}>
                        {SERVICE_ABBR[s.service] ?? s.service}
                      </span>
                      <span className="text-sm text-slate-500 shrink-0 ml-auto">
                        {s.bonusHours
                          ? `${getCalendarDisplayHours(s.service, s.hours)}+${getCalendarDisplayBonusHours(s.bonusHours)}h`
                          : `${getCalendarDisplayHours(s.service, s.hours)}h`}
                      </span>
                      {s.pairSupport && <PairSupportBadge alone={lonePairScheduleIds?.has(s.id) ?? false} className="text-xs" />}
                      {(s.hasWarning || isVacant) && (
                        <span className={`shrink-0 ${isVacant ? "bg-warning" : "bg-orange-600"} text-white text-xs font-bold w-5 h-5 rounded-full flex items-center justify-center`}>!</span>
                      )}
                    </div>
                    <p className="text-base font-medium text-foreground mt-1.5 truncate">
                      {primary}
                      {secondary && <span className="font-normal text-slate-500"> · {secondary}</span>}
                      {isVacant && <span className="ml-1 font-normal text-warning">· 미배정</span>}
                    </p>
                  </button>
                );
              })}

              {dayTodos.map((t) => (
                <div
                  key={t.id}
                  className={`flex items-center gap-2.5 rounded-lg border border-amber-200/70 bg-amber-50/60 px-3 py-2.5 ${t.isDone ? "opacity-50" : ""}`}
                >
                  {!readOnly && (
                    <input
                      type="checkbox"
                      checked={t.isDone}
                      onChange={(e) => onTodoToggle(t.id, e.target.checked)}
                      className="shrink-0 w-5 h-5 rounded accent-amber-500 cursor-pointer"
                    />
                  )}
                  <button
                    onClick={readOnly ? undefined : () => onTodoClick(t)}
                    disabled={readOnly}
                    className={`flex-1 text-left text-sm leading-snug ${t.isDone ? "line-through text-muted-foreground" : "text-foreground"}`}
                  >
                    {t.startTime && <span className="text-amber-600 font-semibold mr-1.5">{t.startTime}</span>}
                    {t.clientName && <span className="text-amber-700 font-medium">[{t.clientName}] </span>}
                    {t.content}
                  </button>
                </div>
              ))}

              {dayShifts.map((shift) => {
                const dayType = shift.dayType ?? "work";
                const isMarker = dayType !== "work";
                const markerLabel = HOUSE_COACH_DAY_TYPE_LABELS[dayType] ?? dayType;
                const educationHours = typeof shift.educationMinutes === "number"
                  ? ` ${round1(shift.educationMinutes / 60)}h`
                  : "";
                return (
                  <button
                    key={shift.id}
                    onClick={readOnly || coachReadOnly ? undefined : () => onCoachShiftClick(shift)}
                    disabled={readOnly || coachReadOnly}
                    className={`w-full flex items-center gap-2.5 text-left rounded-lg border border-purple-200/70 bg-purple-50 px-3 py-2.5 ${readOnly || coachReadOnly ? "" : "hover:brightness-[0.97]"} transition-all duration-150`}
                  >
                    <span className="shrink-0 w-6 h-6 rounded-full bg-purple-500/20 flex items-center justify-center text-purple-600">
                      <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 20 20">
                        <path d="M17.293 13.293A8 8 0 016.707 2.707a8.001 8.001 0 1010.586 10.586z" />
                      </svg>
                    </span>
                    <span className="text-sm font-medium text-purple-800 truncate">{shift.coachName}</span>
                    <span className="text-sm text-purple-600 shrink-0 ml-auto">
                      {isMarker
                        ? `${markerLabel}${educationHours}`
                        : `${shift.shiftCode ? `${shift.shiftCode} · ` : ""}${shift.startTime}–${shift.endTime}${shift.isOvernightEnd ? " (익일)" : ""}`}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
