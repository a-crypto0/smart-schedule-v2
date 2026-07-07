// src/components/ui/HelpTip.tsx
// 용어 도움말 — "?" 버튼을 탭/클릭하면 설명이 열린다.
// hover 전용 title 속성은 터치 기기·고령 사용자가 볼 수 없어 클릭 토글로 만든다.
"use client";
import { useEffect, useRef, useState } from "react";

interface Props {
  text: string;
  /** 스크린리더용 라벨 (기본: "도움말") */
  label?: string;
}

export function HelpTip({ text, label = "도움말" }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <span ref={rootRef} className="relative inline-flex align-middle no-print">
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
        aria-expanded={open}
        aria-label={label}
        className={`w-5 h-5 rounded-full text-xs font-bold inline-flex items-center justify-center transition-colors ${
          open ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-primary/10 hover:text-primary"
        }`}
      >
        ?
      </button>
      {open && (
        <span
          role="tooltip"
          className="absolute left-1/2 -translate-x-1/2 top-full mt-1.5 z-50 w-60 max-w-[80vw] rounded-lg border border-border bg-card px-3 py-2 text-sm font-normal leading-relaxed text-foreground shadow-lg whitespace-normal text-left normal-case tracking-normal"
        >
          {text}
        </span>
      )}
    </span>
  );
}
