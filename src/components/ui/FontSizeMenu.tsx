// src/components/ui/FontSizeMenu.tsx
// 헤더용 글자 크기 메뉴 — "가" 버튼을 누르면 FontSizeControl 팝오버가 열린다.
// 대시보드 하단까지 스크롤하지 않아도 어느 화면에서든 글자 크기를 바꿀 수 있게 한다.
"use client";
import { useEffect, useRef, useState } from "react";
import { FontSizeControl } from "@/components/ui/FontSizeControl";

export function FontSizeMenu() {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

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
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="화면 글자 크기 설정"
        title="화면 글자 크기 설정"
        className={`min-w-[44px] min-h-[44px] px-2 rounded-lg flex items-center justify-center gap-0.5 transition-colors ${
          open
            ? "bg-primary/10 text-primary"
            : "text-muted-foreground hover:text-foreground hover:bg-muted"
        }`}
      >
        <span className="text-base font-bold leading-none">가</span>
        <span className="text-xs font-bold leading-none translate-y-[-2px]">+</span>
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="화면 글자 크기"
          className="absolute right-0 top-full mt-2 w-72 max-w-[90vw] bg-card border border-border rounded-xl shadow-lg p-4 z-50"
        >
          <p className="text-sm font-medium text-foreground mb-2">화면 글자 크기</p>
          <FontSizeControl />
        </div>
      )}
    </div>
  );
}
