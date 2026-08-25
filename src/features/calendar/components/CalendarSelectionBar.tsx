// src/features/calendar/components/CalendarSelectionBar.tsx
// 날짜를 여러 개 고른 동안 뜨는 바 — 몇 개를 골랐는지와 다음에 할 수 있는 일을 보여준다.
// 단축키(Ctrl+Enter)를 모르는 사용자도 버튼으로 같은 일을 할 수 있어야 한다.
"use client";
import { Button } from "@/components/ui/Button";

interface Props {
  selectedDates: string[];
  /** 선택 범위 안에 있는 (필터를 통과한) 기존 근무 수 — 일괄 수정 대상 */
  editableCount: number;
  selectionMode: boolean;
  onBulkCreate: () => void;
  onBulkEdit: () => void;
  onClear: () => void;
}

/** "6/1~6/5 (5일)"처럼 짧게 — 흩어진 선택이면 개수만 말한다. */
function describeSelection(dates: string[]): string {
  if (dates.length === 0) return "";
  const day = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
  if (dates.length === 1) return day(dates[0]);
  const first = dates[0];
  const last = dates[dates.length - 1];
  return `${day(first)}~${day(last)}`;
}

export function CalendarSelectionBar({
  selectedDates,
  editableCount,
  selectionMode,
  onBulkCreate,
  onBulkEdit,
  onClear,
}: Props) {
  return (
    <div className="no-print flex flex-wrap items-center gap-2 border-b border-border bg-accent/60 px-4 py-2 text-xs">
      <span className="font-semibold text-foreground">
        {describeSelection(selectedDates)} · {selectedDates.length}일 선택
      </span>
      <Button size="sm" onClick={onBulkCreate}>일괄 작성</Button>
      <Button
        variant="secondary"
        size="sm"
        onClick={onBulkEdit}
        disabled={editableCount === 0}
        title={editableCount === 0 ? "선택한 날짜에 수정할 근무가 없습니다" : undefined}
      >
        일괄 수정 ({editableCount})
      </Button>
      <Button variant="ghost" size="sm" onClick={onClear}>선택 해제</Button>
      <span className="ml-auto text-muted-foreground">
        {selectionMode
          ? "범위 선택 켜짐 — 날짜를 눌러 추가/해제하세요"
          : "shift+클릭으로 범위 선택"}
        {" · Ctrl+Enter로도 열립니다"}
      </span>
    </div>
  );
}
