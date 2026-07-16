import { clsx } from "clsx";
import type { CalendarView } from "@/features/calendar/components/useCalendarPreferences";

const VIEWS: { value: CalendarView; label: string; managementOnly?: boolean }[] = [
  { value: "month", label: "월" },
  { value: "agenda", label: "목록" },
  { value: "matrix", label: "표", managementOnly: true },
];

export function CalendarViewSwitch({
  value,
  onChange,
  isWorkerOnly,
}: {
  value: CalendarView;
  onChange: (view: CalendarView) => void;
  isWorkerOnly: boolean;
}) {
  return (
    <div className="flex items-center rounded-xl bg-secondary p-1" aria-label="달력 보기 방식">
      {VIEWS.filter((view) => !view.managementOnly || !isWorkerOnly).map((view) => (
        <button
          key={view.value}
          type="button"
          onClick={() => onChange(view.value)}
          aria-pressed={value === view.value}
          title={view.value === "matrix" ? "행=사람, 열=날짜의 표로 봅니다" : undefined}
          className={clsx(
            "min-h-8 rounded-lg px-3 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            value === view.value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {view.label}
        </button>
      ))}
    </div>
  );
}
