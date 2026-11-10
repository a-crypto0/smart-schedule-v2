"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { matchesNameQuery } from "@/domain/shared/nameSearch";

type Item = { id: string; name: string };

/**
 * 검색형 다중선택 필터 드롭다운.
 * - 버튼을 누르면 검색 입력 + 체크박스 목록이 열린다.
 * - 이름 부분일치 또는 초성으로 좁혀서 여러 개를 체크해 필터한다(선택은 부모가 `selectedIds`로 제어).
 * 달력 툴바의 대상자/지원인력 필터에 공용으로 쓴다.
 *
 * `onSearch`를 주면 목록을 **서버에서** 받아온다. 주거코치처럼 전체 명단을 가질 수 없는
 * 역할이 대상자를 하나씩 찾아 여는 경로다 — 그때는 `items`가 이미 고른 것뿐이라
 * 결과에 선택 항목을 합쳐 보여줘야 해제할 수 있다.
 */
export function MultiSelectFilter({
  label,
  items,
  selectedIds,
  onChange,
  placeholder = "검색",
  searchLabel,
  className = "",
  openSignal,
  selectAllIds,
  selectAllLabel,
  onSearch,
  searchMinLength = 1,
  quickGroups,
  onQuickGroup,
  quickGroupsLabel = "묶음으로 한 번에",
}: {
  label: string;
  items: Item[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  placeholder?: string;
  /** 검색 입력의 접근성 이름. 생략하면 placeholder를 쓴다 — 안내 문구를 바꿔도
   *  스크린리더·테스트가 잡는 이름은 그대로 두려고 분리했다. */
  searchLabel?: string;
  className?: string;
  /** 값이 바뀔 때마다 드롭다운을 연다(빈 달력 CTA 등 외부 트리거용). */
  openSignal?: number;
  /** 전체 선택 시 적용할 범위. 생략하면 모든 항목을 선택한다. */
  selectAllIds?: string[];
  selectAllLabel?: string;
  /** 주면 목록을 서버에서 받는다(전체 명단을 가질 수 없는 역할용). */
  onSearch?: (query: string) => Promise<Item[]>;
  /** 서버 검색의 최소 글자 수 — 이보다 짧으면 묻지 않고 몇 글자가 필요한지 안내한다. */
  searchMinLength?: number;
  /**
   * 목록 위에 두는 "한 번에 고르기" 단추(대상자 필터의 팀). 별도 축이 아니라 이 목록의
   * 선택을 바꾸는 지름길이라 `active`는 부모가 현재 선택에서 파생해 넘긴다.
   */
  quickGroups?: { id: string; label: string; active: boolean }[];
  onQuickGroup?: (id: string) => void;
  quickGroupsLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectableIds = useMemo(
    () => selectAllIds ?? items.map((item) => item.id),
    [items, selectAllIds],
  );
  const allSelectableSelected = selectableIds.length > 0
    && selectedIds.length === selectableIds.length
    && selectableIds.every((id) => selectedSet.has(id));

  const [remote, setRemote] = useState<Item[]>([]);
  const [searching, setSearching] = useState(false);
  // 서버 검색 실패(호출 한도·네트워크)를 "결과 없음"과 구분한다 — 없는 줄 알고 포기하지 않게.
  const [searchFailed, setSearchFailed] = useState(false);

  // 서버 검색 모드 — 입력이 멈춘 뒤에만 요청한다(타자마다 부르지 않는다).
  useEffect(() => {
    if (!onSearch) return;
    const q = query.trim();
    setSearchFailed(false);
    if (q.length < searchMinLength) { setRemote([]); setSearching(false); return; }
    setSearching(true);
    let cancelled = false;
    const timer = setTimeout(() => {
      onSearch(q)
        .then((found) => { if (!cancelled) setRemote(found); })
        .catch(() => { if (!cancelled) { setRemote([]); setSearchFailed(true); } })
        .finally(() => { if (!cancelled) setSearching(false); });
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [onSearch, query, searchMinLength]);

  const results = useMemo(() => {
    // 빈 검색어는 matchesNameQuery가 전부 통과시킨다. 초성(ㄱㄷㅇ)도 여기서 걸린다.
    if (!onSearch) return items.filter((i) => matchesNameQuery(i.name, query));
    // 이미 고른 항목은 검색어와 무관하게 남겨야 체크를 풀 수 있다.
    const byId = new Map(items.map((item) => [item.id, item]));
    for (const item of remote) byId.set(item.id, item);
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, "ko"));
  }, [items, onSearch, query, remote]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  // 외부 신호(빈 달력 CTA·근무 추가 버튼)로 드롭다운 열기
  useEffect(() => {
    if (openSignal) setOpen(true);
  }, [openSignal]);

  const toggle = (id: string) => {
    onChange(selectedSet.has(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]);
  };

  const buttonLabel =
    selectedIds.length === 0
      ? `${label} 전체`
      : selectedIds.length === 1
        ? items.find((i) => i.id === selectedIds[0])?.name ?? `${label} 1`
        : `${label} ${selectedIds.length}`;

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={`h-8 w-full flex items-center gap-1.5 rounded-lg border px-2.5 text-xs transition-colors ${
          selectedIds.length > 0
            ? "border-primary/50 bg-primary/5 text-foreground"
            : "border-border bg-card text-muted-foreground hover:text-foreground"
        }`}
      >
        <svg className="w-3.5 h-3.5 shrink-0 text-muted-foreground" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M11 18a7 7 0 100-14 7 7 0 000 14z" />
        </svg>
        <span className="truncate flex-1 text-left">{buttonLabel}</span>
        <svg className={`w-3.5 h-3.5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {/* 트리거가 좁아도 목록·팀 단추·"전체 선택/해제"가 줄바꿈되지 않게 최소 너비를 준다. */}
      {open && (
        <div className="absolute left-0 z-50 mt-1 w-full min-w-60 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-card shadow-lg">
          {quickGroups && quickGroups.length > 0 && onQuickGroup && (
            <div className="border-b border-border p-2">
              <p className="mb-1.5 text-xs font-semibold text-muted-foreground">{quickGroupsLabel}</p>
              <div className="flex flex-wrap gap-1.5">
                {quickGroups.map((group) => (
                  <button
                    key={group.id}
                    type="button"
                    onClick={() => onQuickGroup(group.id)}
                    aria-pressed={group.active}
                    className={group.active
                      ? "min-h-8 rounded-full border border-primary bg-primary px-3 text-xs font-medium text-primary-foreground"
                      : "min-h-8 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-muted"}
                  >
                    {group.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="p-2 border-b border-border">
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={placeholder}
              aria-label={searchLabel ?? placeholder}
              className="w-full h-8 rounded-md border border-border bg-card px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <ul id={listId} className="max-h-64 overflow-auto py-1 custom-scrollbar">
            {results.length === 0 ? (
              <li className="px-3 py-2 text-xs text-muted-foreground">
                {onSearch && searching ? "검색 중…"
                  : onSearch && query.trim().length === 0 ? "이름을 입력해 대상자를 찾으세요"
                    : onSearch && query.trim().length < searchMinLength ? `이름을 ${searchMinLength}글자 이상 입력해 주세요`
                      : onSearch && searchFailed ? "검색하지 못했습니다. 잠시 후 다시 시도해 주세요."
                        : "검색 결과가 없습니다"}
              </li>
            ) : (
              results.map((i) => {
                const checked = selectedSet.has(i.id);
                return (
                  <li key={i.id}>
                    <label className="flex items-center gap-2 px-3 py-1.5 cursor-pointer hover:bg-muted/50">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggle(i.id)}
                        className="w-4 h-4 rounded accent-primary shrink-0"
                      />
                      <span className="truncate text-sm text-foreground">{i.name}</span>
                    </label>
                  </li>
                );
              })
            )}
          </ul>
          {/* 서버 검색 모드는 전체를 알 수 없어 "전체 선택"이 없다 — 해제만 남긴다. */}
          {onSearch && selectedIds.length > 0 && (
            <div className="border-t border-border p-2">
              <button
                type="button"
                onClick={() => onChange([])}
                className="min-h-8 w-full rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                전체 해제 ({selectedIds.length})
              </button>
            </div>
          )}
          {!onSearch && selectableIds.length > 0 && (
            <div className="flex gap-2 border-t border-border p-2">
              <button
                type="button"
                onClick={() => onChange(selectableIds)}
                disabled={allSelectableSelected}
                className="min-h-8 flex-1 rounded-md px-2 text-xs font-medium text-primary hover:bg-primary/5 disabled:text-muted-foreground disabled:opacity-60"
              >
                {selectAllLabel ?? `${label} 전체 선택`}
              </button>
              {selectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => onChange([])}
                  className="min-h-8 flex-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  전체 해제 ({selectedIds.length})
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
