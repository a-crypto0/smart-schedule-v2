// src/components/calendar/cards/HouseCoachCard.tsx
import { memo } from "react";
import type { HouseCoachShift } from "@/types";

interface Props {
  shift: HouseCoachShift;
  onClick: (s: HouseCoachShift) => void;
  readOnly?: boolean;
}

export const HouseCoachCard = memo(function HouseCoachCard({ shift, onClick, readOnly = false }: Props) {
  return (
    <button
      onClick={readOnly ? undefined : () => onClick(shift)}
      disabled={readOnly}
      className="w-full text-left rounded px-1.5 py-1 text-xs leading-none font-medium 
                 bg-purple-100 text-purple-700 border border-purple-200/60 
                 transition-all duration-150 hover:brightness-95
                 flex items-center gap-1"
      title={`${shift.coachName} · ${shift.startTime}-${shift.endTime}${shift.isOvernightEnd ? "(익일)" : ""}`}
    >
      <span className="shrink-0 w-4 h-4 rounded-full bg-purple-500/20 flex items-center justify-center text-purple-600">
        <svg className="w-2.5 h-2.5" fill="currentColor" viewBox="0 0 20 20">
          <path d="M17.293 13.293A8 8 0 016.707 2.707a8.001 8.001 0 1010.586 10.586z" />
        </svg>
      </span>
      <span className="truncate">{shift.coachName}</span>
      <span className="text-purple-500 shrink-0">{shift.startTime}</span>
    </button>
  );
});
