// src/components/calendar/DateActionMenu.tsx
"use client";
import { useEffect, useRef } from "react";
import { format, parseISO } from "date-fns";
import { ko } from "date-fns/locale";
import { HOUSE_COACH_ENABLED } from "@/constants";

interface Props {
  date: string;
  x: number;
  y: number;
  onSelect: (type: "schedule" | "todo" | "coach") => void;
  onClose: () => void;
}

const MENU_ITEMS = [
  {
    type: "schedule" as const,
    label: "근무 추가",
    icon: (
      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />
      </svg>
    ),
    bgHover: "hover:bg-primary/10",
    textColor: "text-primary",
  },
  {
    type: "todo" as const,
    label: "일정 추가",
    icon: (
      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    ),
    bgHover: "hover:bg-amber-50",
    textColor: "text-amber-600",
  },
  // 주거코치 숨김: HOUSE_COACH_ENABLED=true로 복원하면 "주거코치 근무" 메뉴가 다시 나타난다.
  ...(HOUSE_COACH_ENABLED
    ? [{
        type: "coach" as const,
        label: "주거코치 근무",
        icon: (
          <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
            <path d="M17.293 13.293A8 8 0 016.707 2.707a8.001 8.001 0 1010.586 10.586z" />
          </svg>
        ),
        bgHover: "hover:bg-purple-50",
        textColor: "text-purple-600",
      }]
    : []),
];

export function DateActionMenu({ date, x, y, onSelect, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [onClose]);

  const formattedDate = format(parseISO(date), "M월 d일 (EEEE)", { locale: ko });

  const style: React.CSSProperties = {
    position: "fixed",
    top: Math.min(y, window.innerHeight - 200),
    left: Math.min(x, window.innerWidth - 200),
    zIndex: 100,
  };

  return (
    <div 
      ref={ref} 
      style={style} 
      className="bg-card border border-border rounded-xl shadow-xl py-2 w-48 text-sm animate-in fade-in zoom-in-95 duration-150"
    >
      <p className="px-3 py-2 text-xs font-semibold text-foreground border-b border-border">
        {formattedDate}
      </p>
      <div className="py-1">
        {MENU_ITEMS.map(({ type, label, icon, bgHover, textColor }) => (
          <button
            key={type}
            onClick={() => { onSelect(type); onClose(); }}
            className={`w-full text-left px-3 py-2.5 ${bgHover} ${textColor} font-medium flex items-center gap-2.5 transition-colors`}
          >
            {icon}
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
