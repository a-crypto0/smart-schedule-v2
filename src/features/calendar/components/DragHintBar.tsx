// src/features/calendar/components/DragHintBar.tsx
// 드래그 이동 안내 배너 — 1회성(닫으면 다시 안 뜸). UnifiedCalendar 인라인 JSX에서 분리(동작 불변).
"use client";

export function DragHintBar({ onDismiss }: { onDismiss: () => void }) {
  return (
    <div className="no-print hidden md:flex items-center gap-2 px-4 py-2 bg-primary/5 border-b border-border text-xs text-muted-foreground">
      <svg className="w-4 h-4 shrink-0 text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
      </svg>
      <span className="flex-1">근무 카드를 다른 날짜로 끌어 옮길 수 있어요. (휴대폰은 카드를 길게 누른 뒤 이동 · 복사하려면 위쪽 ‘끌어서’에서 ‘복사’를 고르거나 Ctrl을 누른 채 끄세요)</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="안내 닫기"
        className="shrink-0 min-h-[32px] px-2 text-muted-foreground hover:text-foreground"
      >
        ✕
      </button>
    </div>
  );
}
