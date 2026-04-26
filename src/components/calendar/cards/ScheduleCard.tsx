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
      className="w-full text-left rounded-lg px-2 py-1.5 text-white hover:opacity-80 transition-opacity"
      style={{ backgroundColor: color }}
      title={`${schedule.clientName} · ${schedule.service} · ${schedule.startTime}-${schedule.endTime}`}
    >
      <div className="text-xs font-semibold truncate leading-tight">
        {schedule.workerName} [{abbr}] ({schedule.hours}h{schedule.bonusHours ? `+${schedule.bonusHours}h` : ""})
      </div>
      <div className="text-sm opacity-90 truncate leading-tight mt-0.5">
        {schedule.startTime}~{schedule.endTime}
      </div>
    </button>
  );
}
