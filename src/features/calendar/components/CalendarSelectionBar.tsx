// src/features/calendar/components/CalendarSelectionBar.tsx
// 선택 중일 때 뜨는 바 — 무엇을 몇 개 골랐는지와 다음에 할 수 있는 일을 보여준다.
// 단축키(Ctrl+Enter)를 모르는 사용자도 버튼으로 같은 일을 할 수 있어야 한다.
"use client";
import { Button } from "@/components/ui/Button";

interface Props {
  selectedDates: string[];
  /** 직접 고른 근무 건수 — 0이면 고른 날짜의 근무 전부가 수정 대상이다. */
  selectedScheduleCount: number;
  /** 실제 일괄 수정 대상 건수 */
  editableCount: number;
  selectionMode: boolean;
  onBulkCreate: () => void;
  onBulkEdit: () => void;
  onClear: () => void;
}

/** "6/1~6/5"처럼 짧게 — 흩어진 선택이면 양 끝만 말한다. */
function describeDates(dates: string[]): string {
  if (dates.length === 0) return "";
  const day = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
  if (dates.length === 1) return day(dates[0]);
  return `${day(dates[0])}~${day(dates[dates.length - 1])}`;
}

export function CalendarSelectionBar({
  selectedDates,
  selectedScheduleCount,
  editableCount,
  selectionMode,
  onBulkCreate,
  onBulkEdit,
  onClear,
}: Props) {
  // 근무를 직접 골랐으면 그것이 수정 대상이다. 날짜만 골랐으면 그 날짜의 근무 전부가 대상이라
  // 그 사실을 문구로 밝힌다 — 몇 건이 바뀌는지 모르고 저장하면 안 된다.
  const picked = selectedScheduleCount > 0;
  const editLabel = picked
    ? `일괄 수정 (고른 ${selectedScheduleCount}건)`
    : `일괄 수정 (이 날짜 ${editableCount}건)`;

  return (
    <div className="no-print flex flex-wrap items-center gap-2 border-b border-border bg-accent/60 px-4 py-2 text-xs">
      <span className="font-semibold text-foreground">
        {selectedDates.length > 0 && <>{describeDates(selectedDates)} · {selectedDates.length}일</>}
        {selectedDates.length > 0 && picked && " · "}
        {picked && <>근무 {selectedScheduleCount}건</>}
        {" 선택"}
      </span>
      <Button
        size="sm"
        onClick={onBulkCreate}
        disabled={selectedDates.length === 0}
        title={selectedDates.length === 0 ? "빈 날짜를 먼저 고르세요" : undefined}
      >
        일괄 작성
      </Button>
      <Button
        variant="secondary"
        size="sm"
        onClick={onBulkEdit}
        disabled={editableCount === 0}
        title={editableCount === 0 ? "수정할 근무가 없습니다" : undefined}
      >
        {editLabel}
      </Button>
      <Button variant="ghost" size="sm" onClick={onClear}>선택 해제</Button>
      <span className="ml-auto text-muted-foreground">
        {selectionMode
          ? "범위 선택 켜짐 — 날짜·근무를 눌러 추가/해제"
          : "날짜는 shift+클릭으로 구간, 근무는 shift(또는 ctrl)+클릭으로 하나씩"}
        {" · Ctrl+Enter로도 열립니다"}
      </span>
    </div>
  );
}
