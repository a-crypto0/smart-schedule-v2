// src/components/calendar/DateActionMenu.tsx
"use client";
import { useEffect, useRef } from "react";

interface Props {
  date: string;
  x: number;
  y: number;
  onSelect: (type: "schedule" | "todo" | "houseCoach") => void;
  onClose: () => void;
}

export function DateActionMenu({ date, x, y, onSelect, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [onClose]);

  const style: React.CSSProperties = {
    position: "fixed",
    top: Math.min(y, window.innerHeight - 160),
    left: Math.min(x, window.innerWidth - 180),
    zIndex: 100,
  };

  return (
    <div ref={ref} style={style} className="bg-white border rounded-xl shadow-lg py-1 w-44 text-sm">
      <p className="px-3 py-1.5 text-xs text-gray-400 border-b">{date}</p>
      <button onClick={() => { onSelect("schedule"); onClose(); }}
        className="w-full text-left px-3 py-2 hover:bg-blue-50 text-blue-700 font-medium">
        + 근무 추가
      </button>
      <button onClick={() => { onSelect("todo"); onClose(); }}
        className="w-full text-left px-3 py-2 hover:bg-amber-50 text-amber-700 font-medium">
        + 일정 추가
      </button>
      <button onClick={() => { onSelect("houseCoach"); onClose(); }}
        className="w-full text-left px-3 py-2 hover:bg-purple-50 text-purple-700 font-medium">
        + 주거코치 근무
      </button>
    </div>
  );
}
