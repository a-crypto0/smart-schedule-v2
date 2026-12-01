// src/features/calendar/components/AssignedClientFilterBar.tsx
interface AssignedClientFilterBarProps {
  clients: { id: string; name: string }[];
  selectedIds: string[];
  onToggle: (id: string) => void;
  onClear: () => void;
  /** 모바일 필터 패널이 열려 있을 때만 함께 보인다 — CalendarFilterBar와 열림 상태를 공유한다. */
  mobileOpen: boolean;
}

export function AssignedClientFilterBar({ clients, selectedIds, onToggle, onClear, mobileOpen }: AssignedClientFilterBarProps) {
  if (clients.length === 0) return null;
  const hasSelection = clients.some((client) => selectedIds.includes(client.id));

  return (
    // 평소 모바일에서는 감춘다 — 같은 선택을 대상자 필터의 "담당 대상자 전체 선택"이 하고,
    // 좁은 화면에서는 이 줄 하나가 일정 두 건만큼의 높이를 먹는다. 다만 "대상자 선택하기"
    // CTA를 누르면(mobileOpen) 필터 패널과 함께 열어 담당 대상자를 버튼으로 바로 고르게 한다.
    <div className={`no-print ${mobileOpen ? "flex" : "hidden"} items-center gap-2 overflow-x-auto border-b border-border bg-primary/5 px-4 py-2 custom-scrollbar md:flex`}>
      <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground">
        <svg className="size-4 text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a4 4 0 00-3-3.87M9 20H4v-2a4 4 0 013-3.87m6-1.13a4 4 0 10-4-4 4 4 0 004 4z" />
        </svg>
        내 담당
      </span>
      {clients.map((client) => {
        const active = selectedIds.includes(client.id);
        return (
          <button
            key={client.id}
            type="button"
            onClick={() => onToggle(client.id)}
            aria-pressed={active}
            className={active
              ? "h-8 shrink-0 rounded-full border border-primary bg-primary px-3 text-xs font-medium text-primary-foreground"
              : "h-8 shrink-0 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"}
          >
            {client.name}
          </button>
        );
      })}
      {hasSelection && <button type="button" onClick={onClear} className="h-8 shrink-0 px-2 text-xs text-muted-foreground hover:text-foreground">전체 해제</button>}
    </div>
  );
}
