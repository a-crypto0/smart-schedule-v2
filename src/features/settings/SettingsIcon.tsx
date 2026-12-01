// src/features/settings/SettingsIcon.tsx
import type { SettingsTabKey } from "@/features/settings/navigation";

// 화면마다 아이콘이 다르다 — 왼쪽 메뉴를 접었을 때 아이콘만으로 구분돼야 하기 때문이다.
const ICON_PATHS: Record<SettingsTabKey, string> = {
  clients: "M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM22 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75",
  accounts: "M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z",
  availability: "M18.364 5.636L5.636 18.364M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
  attendance: "M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z",
  patterns: "M4 5h16v4H4V5zm0 8h8v7H4v-7zm12 0h4v7h-4v-7z",
  "coach-roster": "M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z",
  holidays: "M4 21V4m0 0h13l-2 4 2 4H4",
  payroll: "M12 2v20M17 5H9.5a3.5 3.5 0 000 7H14a3.5 3.5 0 010 7H6",
  selfpay: "M9 7h6m-6 4h6m-6 4h4M5 3h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2z",
  rates: "M3 4h18v16H3V4zm0 5h18M8 4v16m5-11v11m4-11v11",
  overview: "M4 6a2 2 0 012-2h3v6H4V6zM15 4h3a2 2 0 012 2v4h-5V4zM4 14h5v6H6a2 2 0 01-2-2v-4zM15 14h5v4a2 2 0 01-2 2h-3v-6z",
  data: "M4 7c0 1.7 3.6 3 8 3s8-1.3 8-3-3.6-3-8-3-8 1.3-8 3zm0 0v10c0 1.7 3.6 3 8 3s8-1.3 8-3V7m-16 5c0 1.7 3.6 3 8 3s8-1.3 8-3",
  audit: "M12 8v4l3 3M3 12a9 9 0 109-9 9 9 0 00-6.4 2.6L3 8m0-5v5h5",
};

export function SettingsIcon({ name, className = "size-4" }: { name: SettingsTabKey; className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d={ICON_PATHS[name]} />
    </svg>
  );
}
