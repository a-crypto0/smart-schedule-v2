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
      <div className="text-sm truncate leading-tight">
        <span className="font-bold">{schedule.workerName} [{abbr}]</span>
        <span className="font-bold ml-1">{schedule.startTime}~{schedule.endTime}</span>
        <span className="font-normal ml-1">({schedule.hours}h{schedule.bonusHours ? `+${schedule.bonusHours}h` : ""})</span>
      </div>
    </button>
  );
}
