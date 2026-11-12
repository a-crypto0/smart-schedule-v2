// src/features/calendar/components/cards/ScheduleCard.tsx
import { memo } from "react";
import { SERVICE_ABBR } from "@/constants";
import { getScheduleDisplayName, type ScheduleNameMode } from "@/features/calendar/components/helpers/scheduleDisplay";
import { getCalendarDisplayBonusHours, getCalendarDisplayHours } from "@/domain/schedule/workCalculation";
import { resolveScheduleCardColors, type WorkerColor } from "@/features/calendar/components/helpers/workerColors";
import { isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import { PairSupportBadge, pairSupportTitle } from "@/features/calendar/components/cards/PairSupportBadge";
import type { Schedule } from "@/types";

interface Props {
  schedule: Schedule;
  /** modifiers는 다중 선택(shift/ctrl+클릭) 판정에 쓴다 — 평소 클릭은 편집 모달을 연다.
   *  선택이 없는 뷰(아젠다·표)는 modifiers를 받지 않는 핸들러를 그대로 넘길 수 있다. */
  onClick: (s: Schedule, modifiers?: { shiftKey: boolean; metaKey: boolean }) => void;
  readOnly?: boolean;
  nameMode?: ScheduleNameMode;
  // 지정 시 서비스 대신 지원인력별 색으로 카드를 칠한다(인력색 모드).
  workerColors?: Map<string, WorkerColor>;
  // true면 패턴을 벗어난 "조정된" 근무 — 굵은 테두리로 강조한다.
  isAdjusted?: boolean;
  // 월말 익일 종료 근무를 다음 달 1일에 재표시한 읽기 전용 카드.
  isOvernightContinuation?: boolean;
  // 일괄 수정을 위해 선택된 근무 — 하루에 여러 건이 있어도 고른 것만 눈에 띄어야 한다.
  isSelected?: boolean;
  // 2인 동시 지원 표시가 있는데 짝 근무가 없다(짝을 지우거나 옮긴 뒤) — 점선 `2인?`.
  pairAlone?: boolean;
}

export const ScheduleCard = memo(function ScheduleCard({ schedule, onClick, readOnly = false, nameMode = "worker", workerColors, isAdjusted = false, isOvernightContinuation = false, isSelected = false, pairAlone = false }: Props) {
  const isVacant = isVacantWorkerId(schedule.workerId);
  const colors = resolveScheduleCardColors(schedule.service, schedule.workerId, workerColors);
  const abbr = SERVICE_ABBR[schedule.service] ?? schedule.service;
  const { primary, secondary } = getScheduleDisplayName(schedule, nameMode);
  const displayHours = getCalendarDisplayHours(schedule.service, schedule.hours);
  const displayBonusHours = schedule.bonusHours ? getCalendarDisplayBonusHours(schedule.bonusHours) : 0;
  const hoursDisplay = schedule.bonusHours
    ? `${displayHours}+${displayBonusHours}h`
    : `${displayHours}h`;

  return (
    <button
      onClick={readOnly ? undefined : (event) => onClick(schedule, { shiftKey: event.shiftKey, metaKey: event.metaKey || event.ctrlKey })}
      disabled={readOnly}
      aria-pressed={isSelected || undefined}
      className={`calendar-schedule-card w-full min-w-0 max-w-full overflow-hidden text-left rounded ${isAdjusted ? "border-2 border-slate-800" : "border"} border-l-4 px-2 py-1.5 ${isVacant ? "border-dashed border-warning bg-warning/10" : colors.cardClassName} ${isSelected ? "ring-2 ring-primary ring-offset-1" : ""} transition-all duration-150 hover:brightness-[0.97]`}
      style={{
        ...(isVacant ? {} : colors.cardStyle),
        ...(isAdjusted ? { borderColor: "hsl(var(--foreground))" } : {}),
        borderLeftColor: isVacant ? "hsl(var(--warning))" : colors.accent,
      }}
      title={`${schedule.clientName} · ${schedule.service} · ${schedule.workerName}${isVacant ? "(미배정)" : ""} · ${schedule.startTime}-${schedule.endTime}${schedule.bonusHours ? ` · 공휴일 가산: ${displayBonusHours}h` : ""}${isAdjusted ? " · 조정됨(패턴과 다름)" : ""}${pairSupportTitle(schedule.pairSupport, pairAlone)}${schedule.breakStart && schedule.breakEnd ? ` · 휴게 ${schedule.breakStart}~${schedule.breakEnd}` : ""}${isOvernightContinuation ? " · 전월 말일 근무의 익일 연속" : ""}`}
    >
      <div className="calendar-schedule-content text-xs leading-none">
        <span className={`${colors.badgeClassName} schedule-badge px-1 py-0.5 rounded font-bold shrink-0`} style={colors.badgeStyle}>{abbr}</span>
        {isOvernightContinuation && (
          <span className="shrink-0 rounded bg-violet-100 px-1 py-0.5 font-bold text-violet-700">익</span>
        )}
        <span className="calendar-schedule-names min-w-0 truncate font-medium text-foreground">
          <span className="calendar-schedule-primary">{primary}</span>
          {secondary && <span className="calendar-schedule-secondary font-normal text-slate-500"> · {secondary}</span>}
        </span>
        <span className="calendar-schedule-time text-slate-600">{schedule.startTime}-{schedule.endTime}</span>
        <span className="schedule-hours text-slate-500 shrink-0">({hoursDisplay})</span>
        {schedule.pairSupport && <PairSupportBadge alone={pairAlone} />}
        {(schedule.hasWarning || isVacant) && (
          <span className={`schedule-warning shrink-0 ${isVacant ? "bg-warning" : "bg-orange-600"} text-white font-bold w-4 h-4 rounded-full flex items-center justify-center`}>!</span>
        )}
      </div>
    </button>
  );
});
