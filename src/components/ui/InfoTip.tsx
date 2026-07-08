// src/components/ui/InfoTip.tsx
// 라벨 옆 "?" 도움말 팝오버 — 터치에서도 동작(hover title=과 달리 클릭 토글).
// 외부 클릭·Esc로 닫고, GLOSSARY 정의를 그 자리에서 보여준다. Modal 비의존 경량 컴포넌트.
"use client";
import { useEffect, useId, useRef, useState } from "react";
import { GLOSSARY, type GlossaryEntry } from "@/constants/glossary";

interface Props {
  /** GLOSSARY 키로 참조 (termKey 또는 entry 중 하나) */
  termKey?: string;
  /** 직접 항목 전달 */
  entry?: GlossaryEntry;
  className?: string;
}

export function InfoTip({ termKey, entry, className = "" }: Props) {
  const resolved = entry ?? (termKey ? GLOSSARY[termKey] : undefined);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const bubbleId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!resolved) return null;

  return (
    <span ref={ref} className={`relative inline-flex align-middle ${className}`}>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); e.preventDefault(); setOpen((v) => !v); }}
        aria-label={`${resolved.term} 설명`}
        aria-expanded={open}
        aria-controls={open ? bubbleId : undefined}
        className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-muted text-muted-foreground text-xs font-bold leading-none hover:bg-primary/10 hover:text-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
      >
        ?
      </button>
      {open && (
        <span
          id={bubbleId}
          role="tooltip"
          // 라벨이 굵을 수 있으므로 font-normal로 초기화. 오른쪽 경계 넘침은 max-w로 완화.
          className="absolute left-0 top-7 z-50 w-64 max-w-[80vw] rounded-lg border border-border bg-card p-3 text-left text-sm font-normal shadow-lg"
          onClick={(e) => e.stopPropagation()}
        >
          <span className="block font-semibold text-foreground mb-1">{resolved.term}</span>
          <span className="block text-muted-foreground leading-relaxed">{resolved.def}</span>
        </span>
      )}
    </span>
  );
}
