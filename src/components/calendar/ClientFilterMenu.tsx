// 달력 대상자 다중선택 필터 — 인원이 많아도 한 줄로 유지되는 검색형 드롭다운.
"use client";
import { useEffect, useRef, useState } from "react";
import type { Client } from "@/types";

interface Props {
  clients: Client[];
  selected: string[];
  onChange: (next: string[]) => void;
}

export function ClientFilterMenu({ clients, selected, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  // 바깥 클릭 / Esc 닫기
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const q = query.trim().toLowerCase();
  const filtered = q ? clients.filter((c) => c.name.toLowerCase().includes(q)) : clients;
  const toggle = (id: string) =>
    onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={`h-8 px-3 rounded-lg text-xs font-medium border inline-flex items-center gap-1.5 transition-colors ${
          selected.length > 0
            ? "bg-primary/10 text-primary border-primary/30"
            : "bg-white/60 text-muted-foreground border-white/60 hover:text-foreground"
        }`}
      >
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 4h18M6 10h12M10 16h4" />
        </svg>
        {selected.length === 0 ? "전체 대상자" : `대상자 ${selected.length}명`}
        <svg className={`w-3 h-3 transition-transform ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && (
        <div className="absolute right-0 mt-1.5 w-60 max-w-[80vw] z-50 rounded-xl border border-white/70 bg-white/90 backdrop-blur-xl shadow-glass p-2">
          <div className="relative mb-1.5">
            <svg className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M11 18a7 7 0 100-14 7 7 0 000 14z" />
            </svg>
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="대상자 검색"
              aria-label="대상자 검색"
              className="w-full h-9 pl-8 pr-2 text-sm rounded-lg border border-white/70 bg-white/70 text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary/60"
            />
          </div>
          {selected.length > 0 && (
            <button
              onClick={() => onChange([])}
              className="w-full text-left text-xs text-muted-foreground hover:text-foreground px-2 py-1 mb-0.5"
            >
              선택 초기화 ({selected.length})
            </button>
          )}
          <div className="max-h-64 overflow-y-auto custom-scrollbar">
            {filtered.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-3">결과가 없습니다</p>
            ) : (
              filtered.map((c) => (
                <label
                  key={c.id}
                  className="flex items-center gap-2 px-2 py-2 rounded-lg hover:bg-white/70 cursor-pointer text-sm min-h-[40px]"
                >
                  <input
                    type="checkbox"
                    checked={selected.includes(c.id)}
                    onChange={() => toggle(c.id)}
                    className="w-4 h-4 rounded accent-primary shrink-0"
                  />
                  <span className="truncate text-foreground">{c.name}</span>
                </label>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
