// src/features/calendar/components/useCopyModifierKey.ts
// 데스크톱에서 Ctrl(맥은 Cmd)을 누르고 있는 동안은 끌어 놓기가 옮기기가 아니라 복사다.
"use client";
import { useEffect, useState } from "react";

export function useCopyModifierKey(): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    const down = (e: KeyboardEvent) => { if (e.key === "Control" || e.key === "Meta") setHeld(true); };
    const up = (e: KeyboardEvent) => { if (e.key === "Control" || e.key === "Meta") setHeld(false); };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, []);
  return held;
}
