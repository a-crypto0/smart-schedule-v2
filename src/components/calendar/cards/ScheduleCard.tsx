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
      className="w-full text-left rounded px-1.5 py-0.5 text-xs truncate text-white font-medium hover:opacity-80 group relative"
      style={{ backgroundColor: color }}
      title={`${schedule.clientName} · ${schedule.service} · ${schedule.startTime}-${schedule.endTime}${schedule.bonusHours ? ` · 공휴일 가산: ${schedule.bonusHours}h` : ""}`}
    >
      <span className="flex items-center gap-1">
        {schedule.workerName} [{abbr}] {schedule.startTime}~{schedule.endTime} ({schedule.hours}h{schedule.bonusHours ? `+${schedule.bonusHours}h` : ""})
        {schedule.bonusHours && (
          <span className="shrink-0 ml-auto text-yellow-300 font-bold text-[10px] leading-3 px-1 py-0 rounded bg-yellow-600/50 group-hover:bg-yellow-600">
            ★
          </span>
        )}
      </span>
    </button>
  );
}
