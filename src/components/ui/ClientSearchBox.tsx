"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { matchesNameQuery } from "@/domain/shared/nameSearch";
import { typeAsHangul } from "@/domain/shared/hangulTyping";

type ClientLike = { id: string; name: string };

/**
 * 대상자 이름으로 빠르게 찾는 검색형 콤보박스.
 * - 타이핑하면 이름 부분일치 또는 초성으로 후보를 좁히고, 클릭/Enter로 선택한다.
 * - 선택 상태는 부모가 `selectedId`로 제어하고, 지우기(X)는 빈 문자열로 콜백한다.
 * 달력 필터와 대시보드 검색에서 함께 사용한다.
 */
export function ClientSearchBox({
  clients,
  selectedId = "",
  onSelect,
  placeholder = "대상자 이름 또는 초성 (예: ㄱㄱㅅ)",
  className = "",
  inputClassName = "h-8 text-xs",
  autoFocus = false,
}: {
  clients: ClientLike[];
  selectedId?: string;
  onSelect: (id: string) => void;
  placeholder?: string;
  className?: string;
  inputClassName?: string;
  autoFocus?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const selected = useMemo(
    () => clients.find((c) => c.id === selectedId),
    [clients, selectedId],
  );

  // 빈 검색어는 matchesNameQuery가 전부 통과시키므로 분기 없이 그대로 거른다.
  const results = useMemo(
    () => clients.filter((c) => matchesNameQuery(c.name, query)).slice(0, 50),
    [clients, query],
  );

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(() => setActiveIdx(0), [query, open]);

  const choose = (id: string) => {
    onSelect(id);
    setQuery("");
    setOpen(false);
  };

  const clear = () => {
    onSelect("");
    setQuery("");
    setOpen(false);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) setOpen(true);
      setActiveIdx((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      if (open && results[activeIdx]) {
        e.preventDefault();
        choose(results[activeIdx].id);
      }
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  // 닫혀 있고 선택값이 있으면 그 이름을, 그 외에는 타이핑 중인 질의를 보여준다.
  const displayValue = open ? query : (selected?.name ?? "");

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <div className="relative">
        <svg
          className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"
          fill="none" stroke="currentColor" viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M11 18a7 7 0 100-14 7 7 0 000 14z" />
        </svg>
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          autoFocus={autoFocus}
          value={displayValue}
          placeholder={placeholder}
          onChange={(e) => { setQuery(typeAsHangul(e.target.value)); setOpen(true); }}
          lang="ko"
          onFocus={() => setOpen(true)}
          onKeyDown={handleKeyDown}
          className={`w-full rounded-lg border border-border bg-card pl-8 ${selected || query ? "pr-8" : "pr-2.5"} text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 ${inputClassName}`}
        />
        {(selected || query) && (
          <button
            type="button"
            onClick={clear}
            aria-label="검색어 지우기"
            className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        )}
      </div>

      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-50 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-border bg-card py-1 shadow-lg custom-scrollbar"
        >
          {results.length === 0 ? (
            <li className="px-3 py-2 text-xs text-muted-foreground">검색 결과가 없습니다</li>
          ) : (
            results.map((c, idx) => (
              <li key={c.id} role="option" aria-selected={c.id === selectedId}>
                <button
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => choose(c.id)}
                  className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm ${
                    idx === activeIdx ? "bg-secondary" : ""
                  } ${c.id === selectedId ? "font-semibold text-primary" : "text-foreground"}`}
                >
                  <span className="truncate">{c.name}</span>
                  {c.id === selectedId && (
                    <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                  )}
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
