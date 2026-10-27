// src/features/calendar/components/cards/PairSupportBadge.tsx
// 2인 동시 지원(예외) 표시 — 근무 카드·일정 목록·표 보기가 같이 쓴다.
// 일일 한도 경고(`!`)와 뜻이 달라 모양도 다르게 둔다. 짝이 없으면 점선 `2인?`.

/** 카드 툴팁에 붙일 한 줄. 표시가 없으면 빈 문자열. */
export function pairSupportTitle(pairSupport: boolean | undefined, alone: boolean): string {
  if (!pairSupport) return "";
  return alone ? " · 2인 동시 지원(함께 지원하는 근무 없음)" : " · 2인 동시 지원(예외)";
}

export function PairSupportBadge({ alone = false, className = "" }: { alone?: boolean; className?: string }) {
  return (
    <span
      className={`shrink-0 rounded px-1 py-0.5 font-bold leading-none ${alone ? "border border-dashed border-warning bg-card text-warning" : "bg-warning text-white"} ${className}`}
      title={alone ? "2인 동시 지원 — 함께 지원하는 근무가 없습니다" : "2인 동시 지원(예외)"}
    >
      {alone ? "2인?" : "2인"}
    </span>
  );
}
