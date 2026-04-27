// src/components/calendar/cards/ScheduleCard.tsx
import { SERVICE_ABBR, SERVICE_COLORS } from "@/constants";
import type { Schedule } from "@/types";

interface Props {
  schedule: Schedule;
  onClick: (s: Schedule) => void;
}

export function ScheduleCard({ schedule, onClick }: Props) {
  const color = SERVICE_COLORS[schedule.service] ?? "#6B7280";
  const abbr = SERVICE_ABBR[schedule.service] ?? schedule.service;

  return (
    <button
      onClick={() => onClick(schedule)}
      className="w-full text-left rounded-lg px-2 py-1.5 text-white transition-all duration-150 group relative overflow-hidden shadow-sm hover:shadow-md"
      style={{ backgroundColor: color }}
      title={`${schedule.clientName} · ${schedule.service} · ${schedule.startTime}-${schedule.endTime}${schedule.bonusHours ? ` · 공휴일 가산: ${schedule.bonusHours}h` : ""}`}
    >
      <div className="absolute inset-0 bg-white/0 group-hover:bg-white/10 transition-colors duration-150" />
      <div className="relative text-xs leading-tight">
        <div className="flex items-center gap-1 font-semibold truncate">
          <span className="bg-white/20 px-1 py-0.5 rounded text-[10px]">{abbr}</span>
          <span className="truncate">{schedule.workerName}</span>
          {schedule.hasWarning && (
            <span className="shrink-0 ml-auto bg-orange-500/80 text-white text-[9px] font-bold px-1 rounded">
              !
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 mt-0.5 text-white/90">
          <span>{schedule.startTime}~{schedule.endTime}</span>
          <span className="text-white/70">({schedule.hours}h{schedule.bonusHours ? `+${schedule.bonusHours}` : ""})</span>
        </div>
      </div>
    </button>
  );
}
