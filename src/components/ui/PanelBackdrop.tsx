// src/components/ui/PanelBackdrop.tsx
// 옆에서 밀려 나오는 드로어 뒤에 까는 반투명 배경 — 누르면 드로어를 닫는다. 인쇄에는 나오지 않는다.
// 서랍 패널(`Drawer`)과 근무표 현황 도킹이 쓴다(A5-051). 배경은 동작 단추가 아니므로 기본 커서다.
"use client";

export function PanelBackdrop({
  label,
  onClick,
  className = "",
}: {
  /** 스크린리더가 읽는 이름 — "○○ 패널 닫기" */
  label: string;
  onClick: () => void;
  /** 화면 폭에 따라 감출 때(`xl:hidden` 등) */
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`no-print fixed inset-0 z-30 cursor-default bg-black/20 ${className}`}
      aria-label={label}
      onClick={onClick}
    />
  );
}
