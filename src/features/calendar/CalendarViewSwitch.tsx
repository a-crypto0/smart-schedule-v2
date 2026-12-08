// src/features/calendar/CalendarViewSwitch.tsx
import { clsx } from "clsx";
import type { CalendarView } from "@/features/calendar/components/useCalendarPreferences";

const VIEWS: { value: CalendarView; label: string; managementOnly?: boolean }[] = [
  { value: "month", label: "월" },
  { value: "agenda", label: "목록" },
  // 표는 행=사람 × 열=날짜라 130행 × 31열이 된다 — 휴대폰에서는 읽을 수 없고,
  // 모바일 토글에는 아예 없다(월⇄목록 두 상태뿐).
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
  // 모바일은 월⇄목록 두 상태만 오가므로 버튼 하나로 접는다. 지금 화면이 아니라
  // "누르면 바뀔 곳"을 라벨로 보여준다(월 화면이면 버튼은 "목록", 목록이면 "월").
  const mobileNext: CalendarView = value === "agenda" ? "month" : "agenda";
  const mobileLabel = mobileNext === "month" ? "월" : "목록";

  return (
    <>
      <button
        type="button"
        onClick={() => onChange(mobileNext)}
        className="min-h-8 shrink-0 rounded-xl bg-secondary px-3 text-xs font-semibold text-foreground transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden"
      >
        {mobileLabel}
      </button>
      <div className="hidden items-center rounded-xl bg-secondary p-1 md:flex" aria-label="달력 보기 방식">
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
    </>
  );
}
