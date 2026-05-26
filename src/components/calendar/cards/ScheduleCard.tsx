// src/components/calendar/cards/ScheduleCard.tsx
import { SERVICE_ABBR, SERVICE_COLORS } from "@/constants";
import type { Schedule } from "@/types";

interface Props {
  schedule: Schedule;
  onClick: (s: Schedule) => void;
  readOnly?: boolean;
}

export function ScheduleCard({ schedule, onClick, readOnly = false }: Props) {
  const color = SERVICE_COLORS[schedule.service] ?? "#6B7280";
  const abbr = SERVICE_ABBR[schedule.service] ?? schedule.service;
  const hoursDisplay = schedule.bonusHours 
    ? `${schedule.hours}+${schedule.bonusHours}h` 
    : `${schedule.hours}h`;

  return (
    <button
      onClick={readOnly ? undefined : () => onClick(schedule)}
      disabled={readOnly}
      className="w-full text-left rounded px-2 py-1.5 text-white transition-all duration-150 hover:brightness-110"
      style={{ backgroundColor: color }}
      title={`${schedule.clientName} · ${schedule.service} · ${schedule.startTime}-${schedule.endTime}${schedule.bonusHours ? ` · 공휴일 가산: ${schedule.bonusHours}h` : ""}`}
    >
      <div className="flex items-center gap-1.5 text-xs leading-none">
        <span className="bg-white/25 px-1 py-0.5 rounded text-[10px] font-bold shrink-0">{abbr}</span>
        <span className="truncate font-medium">{schedule.workerName}</span>
        <span className="text-white/90 shrink-0 ml-auto">{schedule.startTime}-{schedule.endTime}</span>
        <span className="schedule-hours text-white/70 shrink-0">({hoursDisplay})</span>
        {schedule.hasWarning && (
          <span className="schedule-warning shrink-0 bg-orange-400 text-white text-[9px] font-bold w-4 h-4 rounded-full flex items-center justify-center">!</span>
        )}
      </div>
    </button>
  );
}
