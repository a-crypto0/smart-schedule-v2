// src/features/calendar/CalendarMenuItem.tsx
import type { ReactNode } from "react";

export function CalendarMenuItem({
  label,
  onClick,
  icon,
  destructive = false,
  active = false,
  activeLabel = "켜짐",
  className = "",
}: {
  label: string;
  onClick: () => void;
  icon: ReactNode;
  destructive?: boolean;
  active?: boolean;
  /** 켜진 항목 옆 표시 — 스위치는 "켜짐", 기본 형식 같은 선택지는 "기본". */
  activeLabel?: string;
  /** 반응형 표시 제어용(`md:hidden` / `hidden md:flex`). 래퍼 없이 걸기 위해 둔다. */
  className?: string;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={`${destructive
        ? "flex min-h-11 w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm text-destructive transition-colors hover:bg-destructive/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        : "flex min-h-11 w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"} ${className}`.trim()}
    >
      <span className="shrink-0" aria-hidden>{icon}</span>
      <span className="flex-1">{label}</span>
      {active && <span className="text-xs font-semibold text-primary">{activeLabel}</span>}
    </button>
  );
}
