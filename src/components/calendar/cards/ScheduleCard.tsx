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
      className="w-full text-left rounded px-1.5 py-0.5 text-xs truncate text-white font-medium hover:opacity-80"
      style={{ backgroundColor: color }}
      title={`${schedule.clientName} · ${schedule.service} · ${schedule.startTime}-${schedule.endTime}`}
    >
      {schedule.workerName} [{abbr}] {schedule.startTime}~{schedule.endTime} ({schedule.hours}h{schedule.bonusHours ? `+${schedule.bonusHours}h` : ""})
    </button>
  );
}
