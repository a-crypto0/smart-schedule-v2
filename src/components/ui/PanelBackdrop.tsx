// src/components/ui/PanelBackdrop.tsx
// 옆에서 밀려 나오는 드로어 뒤에 까는 반투명 배경 — 누르면 드로어를 닫는다. 인쇄에는 나오지 않는다.
// 달력(일괄 작업·시나리오·현황)과 주거코치 근무표(가져오기·연차 자동배치)가 각자 한 벌씩 두던 것을 모았다(A5-051).
// 예전 복사본은 커서(pointer/default)와 인쇄 제외 여부가 조금씩 달랐다 — 배경은 동작 단추가 아니므로 기본 커서로 맞췄다.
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
