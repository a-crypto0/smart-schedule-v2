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
      className="w-full text-left rounded px-1.5 py-1 text-white transition-all duration-150 group relative overflow-hidden hover:brightness-110"
      style={{ backgroundColor: color }}
      title={`${schedule.clientName} · ${schedule.service} · ${schedule.startTime}-${schedule.endTime}${schedule.bonusHours ? ` · 공휴일 가산: ${schedule.bonusHours}h` : ""}`}
    >
      <div className="flex items-center gap-1 text-[11px] leading-none">
        <span className="bg-white/25 px-1 py-0.5 rounded text-[9px] font-bold shrink-0">{abbr}</span>
        <span className="truncate font-medium">{schedule.workerName}</span>
        <span className="text-white/80 shrink-0">{schedule.startTime}</span>
        {schedule.hasWarning && (
          <span className="shrink-0 bg-orange-400 text-white text-[8px] font-bold w-3 h-3 rounded-full flex items-center justify-center">!</span>
        )}
      </div>
    </button>
  );
}
