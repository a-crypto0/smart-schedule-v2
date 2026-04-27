// src/components/calendar/cards/HouseCoachCard.tsx
import type { HouseCoachShift } from "@/types";

interface Props {
  shift: HouseCoachShift;
  onClick: (s: HouseCoachShift) => void;
}

export function HouseCoachCard({ shift, onClick }: Props) {
  return (
    <button
      onClick={() => onClick(shift)}
      className="w-full text-left rounded-lg px-2 py-1.5 text-xs leading-tight font-medium 
                 bg-gradient-to-r from-purple-100 to-purple-50 
                 text-purple-700 border border-purple-200/60 
                 transition-all duration-150 hover:shadow-sm hover:from-purple-150 hover:to-purple-100
                 flex items-center gap-1.5"
      title={`${shift.coachName} · ${shift.startTime}-${shift.endTime}${shift.isOvernightEnd ? "(익일)" : ""}`}
    >
      <span className="shrink-0 w-5 h-5 rounded-full bg-purple-500/20 flex items-center justify-center text-purple-600">
        <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
          <path d="M17.293 13.293A8 8 0 016.707 2.707a8.001 8.001 0 1010.586 10.586z" />
        </svg>
      </span>
      <span className="truncate">
        {shift.coachName} {shift.startTime}{shift.isOvernightEnd ? "~익일" : `~${shift.endTime}`}
      </span>
    </button>
  );
}
