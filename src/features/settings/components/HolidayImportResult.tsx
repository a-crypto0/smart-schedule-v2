// src/features/settings/components/HolidayImportResult.tsx
// 불러오기 결과(설계 D4-06) — 새로 생긴 날(지운 공휴일이 다시 생긴 것일 수 있다)과 수동으로 넣어 그대로 둔 날을 닫을 때까지 보인다.
"use client";
import type { HolidayImportOutcome } from "@/features/settings/components/useHolidayImport";

export function HolidayImportResult({ outcome, onClose }: { outcome: HolidayImportOutcome; onClose: () => void }) {
  const { year, created, keptManual } = outcome;
  return (
    <section aria-label={`${year}년 불러오기 결과`} className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-medium text-amber-900">{year}년 불러오기 결과 — 확인해 주세요</h4>
        <button type="button" onClick={onClose} className="text-xs text-amber-800 underline">닫기</button>
      </div>
      {created.length > 0 && (
        <div>
          <p className="text-amber-900">새로 생긴 날 {created.length}건 — 일부러 지운 공휴일이 다시 생겼다면 아래 목록에서 다시 지우세요.</p>
          <ul className="mt-1 space-y-0.5 text-gray-800">
            {created.map((holiday) => (
              <li key={holiday.date}><span className="font-mono">{holiday.date}</span> {holiday.name}</li>
            ))}
          </ul>
        </div>
      )}
      {keptManual.length > 0 && (
        <div>
          <p className="text-amber-900">수동으로 넣은 날이라 그대로 둔 날 {keptManual.length}건 — 불러온 값으로 바꾸려면 그 날을 지우고 다시 불러오세요.</p>
          <ul className="mt-1 space-y-0.5 text-gray-800">
            {keptManual.map((holiday) => (
              <li key={holiday.date}><span className="font-mono">{holiday.date}</span> (불러온 이름: {holiday.name})</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
