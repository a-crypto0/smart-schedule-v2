// 달력 인력(지원인력) 단일선택 필터 — 150명 규모에서도 검색으로 빠르게 고르는 드롭다운.
"use client";
import { useEffect, useRef, useState } from "react";
import type { Worker } from "@/types";

interface Props {
  workers: Worker[];
  selectedId: string;          // "" = 전체 인력
  onSelect: (id: string) => void;
}

export function WorkerFilterMenu({ workers, selectedId, onSelect }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);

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
  const filtered = q ? workers.filter((w) => w.name.toLowerCase().includes(q)) : workers;
  const selectedName = workers.find((w) => w.id === selectedId)?.name;
  const pick = (id: string) => { onSelect(id); setOpen(false); setQuery(""); };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={`h-8 px-3 rounded-lg text-xs font-medium border inline-flex items-center gap-1.5 transition-colors ${
          selectedId
            ? "bg-primary/10 text-primary border-primary/30"
            : "bg-white/70 backdrop-blur-sm text-muted-foreground border-white/60 hover:text-foreground"
        }`}
      >
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
        </svg>
        <span className="max-w-[7rem] truncate">{selectedName ?? "전체 인력"}</span>
        <svg className={`w-3 h-3 transition-transform ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && (
        <div className="absolute right-0 mt-1.5 w-52 max-w-[80vw] z-50 rounded-xl border border-white/70 bg-white/90 backdrop-blur-xl shadow-glass p-2">
          <div className="relative mb-1.5">
            <svg className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M11 18a7 7 0 100-14 7 7 0 000 14z" />
            </svg>
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="인력 검색"
              aria-label="인력 검색"
              className="w-full h-9 pl-8 pr-2 text-sm rounded-lg border border-white/70 bg-white/70 text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary/60"
            />
          </div>
          <div className="max-h-64 overflow-y-auto custom-scrollbar">
            <button
              onClick={() => pick("")}
              className={`w-full text-left px-2 py-2 rounded-lg text-sm min-h-[40px] ${
                !selectedId ? "bg-primary/10 text-primary font-medium" : "hover:bg-white/70 text-foreground"
              }`}
            >
              전체 인력
            </button>
            {filtered.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-3">결과가 없습니다</p>
            ) : (
              filtered.map((w) => (
                <button
                  key={w.id}
                  onClick={() => pick(w.id)}
                  className={`w-full text-left px-2 py-2 rounded-lg text-sm min-h-[40px] truncate ${
                    selectedId === w.id ? "bg-primary/10 text-primary font-medium" : "hover:bg-white/70 text-foreground"
                  }`}
                >
                  {w.name}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
