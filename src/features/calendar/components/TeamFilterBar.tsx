interface TeamFilterBarProps {
  teams: { name: string; clientIds: string[] }[];
  selectedIds: string[];
  onSelectTeam: (ids: string[]) => void;
  onClear: () => void;
}

/** 팀 단위 열람 — 팀 칩을 누르면 그 팀의 대상자 전체를 선택한다. */
export function TeamFilterBar({ teams, selectedIds, onSelectTeam, onClear }: TeamFilterBarProps) {
  if (teams.length === 0) return null;
  const selectedSet = new Set(selectedIds);
  const hasSelection = selectedIds.length > 0;

  return (
    <div className="no-print flex items-center gap-2 overflow-x-auto border-b border-border bg-primary/5 px-4 py-2 custom-scrollbar">
      <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground">
        <svg className="size-4 text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14-4H5m14 8H5m14 4H5" />
        </svg>
        팀
      </span>
      {teams.map((team) => {
        const active = team.clientIds.length > 0 && team.clientIds.every((id) => selectedSet.has(id));
        return (
          <button
            key={team.name}
            type="button"
            onClick={() => onSelectTeam(team.clientIds)}
            aria-pressed={active}
            className={active
              ? "h-8 shrink-0 rounded-full border border-primary bg-primary px-3 text-xs font-medium text-primary-foreground"
              : "h-8 shrink-0 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"}
          >
            {team.name} ({team.clientIds.length})
          </button>
        );
      })}
      {hasSelection && <button type="button" onClick={onClear} className="h-8 shrink-0 px-2 text-xs text-muted-foreground hover:text-foreground">전체 해제</button>}
    </div>
  );
}
