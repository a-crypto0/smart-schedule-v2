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
      className="w-full text-left rounded px-1.5 py-0.5 text-xs truncate font-medium bg-purple-100 text-purple-700 border border-purple-200 hover:bg-purple-200"
      title={`${shift.coachName} · ${shift.startTime}-${shift.endTime}${shift.isOvernightEnd ? "(익일)" : ""}`}
    >
      🌙 {shift.coachName} {shift.startTime}{shift.isOvernightEnd ? "~익일" : `~${shift.endTime}`}
    </button>
  );
}
