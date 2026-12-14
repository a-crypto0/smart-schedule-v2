// src/features/settings/components/HolidayImportBox.tsx
// 공휴일 자동 불러오기 칸 — 연도 고르기와 불러오기 단추. 상태는 `useHolidayImport`가 든다.
"use client";
import { Button } from "@/components/ui/Button";

export function HolidayImportBox({
  fetchYear,
  setFetchYear,
  loading,
  disabled,
  onFetch,
}: {
  fetchYear: number;
  setFetchYear: (year: number) => void;
  loading: boolean;
  disabled: boolean;
  onFetch: () => void;
}) {
  const currentYear = new Date().getFullYear();
  return (
    <div className="bg-primary/5 rounded-xl p-4 border border-primary/20">
      <div className="flex items-center gap-2 mb-3">
        <svg className="w-5 h-5 text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
        </svg>
        <span className="text-sm font-medium text-foreground">공휴일 자동 불러오기</span>
      </div>
      <div className="flex gap-2 items-center">
        <select value={fetchYear} onChange={(e) => setFetchYear(Number(e.target.value))} className="settings-select">
          {[currentYear - 1, currentYear, currentYear + 1].map((y) => (
            <option key={y} value={y}>{y}년</option>
          ))}
        </select>
        <Button size="sm" onClick={onFetch} disabled={loading || disabled}>
          {loading ? (
            <span className="flex items-center gap-1.5">
              <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
              </svg>
              불러오는 중
            </span>
          ) : "불러오기"}
        </Button>
      </div>
    </div>
  );
}
