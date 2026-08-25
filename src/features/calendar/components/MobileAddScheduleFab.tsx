// src/features/calendar/components/MobileAddScheduleFab.tsx
// 모바일 "근무 추가" 플로팅 버튼 — 하단 탭바(h-16) 위에 배치.
// UnifiedCalendar 인라인 JSX에서 분리(동작 불변).
"use client";

export function MobileAddScheduleFab({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="근무 추가"
      className="no-print md:hidden fixed right-4 bottom-20 z-40 h-14 w-14 rounded-full bg-primary text-primary-foreground shadow-lg flex items-center justify-center active:scale-95 transition-transform"
    >
      <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
      </svg>
    </button>
  );
}
