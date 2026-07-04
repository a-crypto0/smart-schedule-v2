// src/components/calendar/cards/ScheduleCard.tsx
import { memo } from "react";
import { DEFAULT_SERVICE_COLOR_STYLE, SERVICE_ABBR, SERVICE_COLOR_STYLES } from "@/constants";
import { getScheduleDisplayName, type ScheduleNameMode } from "@/utils/scheduleDisplay";
import { getCalendarDisplayHours } from "@/utils/workCalculation";
import type { Schedule } from "@/types";

interface Props {
  schedule: Schedule;
  onClick: (s: Schedule) => void;
  readOnly?: boolean;
  nameMode?: ScheduleNameMode;
}

export const ScheduleCard = memo(function ScheduleCard({ schedule, onClick, readOnly = false, nameMode = "worker" }: Props) {
  const st = SERVICE_COLOR_STYLES[schedule.service] ?? DEFAULT_SERVICE_COLOR_STYLE;
  const abbr = SERVICE_ABBR[schedule.service] ?? schedule.service;
  const { primary, secondary } = getScheduleDisplayName(schedule, nameMode);
  const displayHours = getCalendarDisplayHours(schedule.service, schedule.hours);
  const hoursDisplay = schedule.bonusHours
    ? `${displayHours}+${schedule.bonusHours}h`
    : `${displayHours}h`;

  return (
    <button
      onClick={readOnly ? undefined : () => onClick(schedule)}
      disabled={readOnly}
      className={`w-full text-left rounded border border-l-4 px-2 py-1.5 ${st.card} transition-all duration-150 hover:brightness-[0.97]`}
      style={{ borderLeftColor: st.accent }}
      title={`${schedule.clientName} · ${schedule.service} · ${schedule.workerName} · ${schedule.startTime}-${schedule.endTime}${schedule.bonusHours ? ` · 공휴일 가산: ${schedule.bonusHours}h` : ""}`}
    >
      <div className="flex items-center gap-1.5 text-xs leading-none">
        <span className={`${st.badge} px-1 py-0.5 rounded text-[10px] font-bold shrink-0`}>{abbr}</span>
        <span className="truncate font-medium text-foreground">
          {primary}
          {secondary && <span className="font-normal text-slate-500"> · {secondary}</span>}
        </span>
        <span className="text-slate-600 shrink-0 ml-auto">{schedule.startTime}-{schedule.endTime}</span>
        <span className="schedule-hours text-slate-500 shrink-0">({hoursDisplay})</span>
        {schedule.hasWarning && (
          <span className="schedule-warning shrink-0 bg-orange-600 text-white text-[9px] font-bold w-4 h-4 rounded-full flex items-center justify-center">!</span>
        )}
      </div>
    </button>
  );
});
