// src/features/calendar/components/cards/HouseCoachCard.tsx
import { memo } from "react";
import { HOUSE_COACH_DAY_TYPE_LABELS } from "@/constants";
import type { HouseCoachShift } from "@/types";
import { round1 } from "@/domain/shared/rounding";

interface Props {
  shift: HouseCoachShift;
  onClick: (s: HouseCoachShift) => void;
  readOnly?: boolean;
}

// 마커(주휴/연차/교육·회의)별 톤 — 근무(보라)와 한눈에 구분되도록
const MARKER_STYLES: Record<string, string> = {
  weeklyRest: "bg-sky-100 text-sky-700 border-sky-200/60",
  annualLeave: "bg-emerald-100 text-emerald-700 border-emerald-200/60",
  education: "bg-amber-100 text-amber-800 border-amber-200/60",
};

export const HouseCoachCard = memo(function HouseCoachCard({ shift, onClick, readOnly = false }: Props) {
  const dayType = shift.dayType ?? "work";

  if (dayType !== "work") {
    const label = HOUSE_COACH_DAY_TYPE_LABELS[dayType] ?? dayType;
    const educationHours = typeof shift.educationMinutes === "number"
      ? ` ${round1(shift.educationMinutes / 60)}h`
      : "";
    return (
      <button
        onClick={readOnly ? undefined : () => onClick(shift)}
        disabled={readOnly}
        className={`calendar-coach-card w-full min-w-0 max-w-full overflow-hidden text-left rounded px-1.5 py-1 text-xs leading-none font-medium border
                   transition-all duration-150 hover:brightness-95 flex items-center gap-1
                   ${MARKER_STYLES[dayType] ?? "bg-gray-100 text-gray-700 border-gray-200/60"}`}
        title={`${shift.coachName} · ${label}${educationHours}`}
      >
        <span className="truncate">{shift.coachName}</span>
        <span className="shrink-0 font-semibold">{label}{educationHours}</span>
      </button>
    );
  }

  return (
    <button
      onClick={readOnly ? undefined : () => onClick(shift)}
      disabled={readOnly}
      className="calendar-coach-card w-full min-w-0 max-w-full overflow-hidden text-left rounded px-1.5 py-1 text-xs leading-none font-medium
                 bg-purple-100 text-purple-700 border border-purple-200/60
                 transition-all duration-150 hover:brightness-95
                 flex items-center gap-1"
      title={`${shift.coachName}${shift.shiftCode ? ` · ${shift.shiftCode}` : ""} · ${shift.startTime}-${shift.endTime}${shift.isOvernightEnd ? "(익일)" : ""}`}
    >
      <span className="shrink-0 w-4 h-4 rounded-full bg-purple-500/20 flex items-center justify-center text-purple-600">
        <svg className="w-2.5 h-2.5" fill="currentColor" viewBox="0 0 20 20">
          <path d="M17.293 13.293A8 8 0 016.707 2.707a8.001 8.001 0 1010.586 10.586z" />
        </svg>
      </span>
      <span className="calendar-coach-name min-w-0 truncate">{shift.coachName}</span>
      {/* 누가 몇시~몇시 근무하는지: 코드 대신 실제 시간 표시(자정 넘김은 +) */}
      <span className="calendar-coach-time shrink-0 text-purple-500">{shift.startTime}~{shift.endTime}{shift.isOvernightEnd ? "+" : ""}</span>
    </button>
  );
});
