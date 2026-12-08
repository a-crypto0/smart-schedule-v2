// src/domain/availability/unavailableBlocks.ts
// 근무 불가 블록의 자리·정렬·날짜 수·이름표 — 관리 › 근무 불가(`src/features/settings/components/availability/availabilityView.ts`)와
// 지원인력 홈 '내 근무 불가'(`src/features/dashboard/components/MyAvailabilityCard.tsx`)가 같은 말로 그리게 한 벌로 둔다.
// 저장 모양(`workerAvailability/{YYYY-MM}.byWorker.{uid}` = 블록 배열, 시각 없으면 종일)은 `src/types/availability.ts`가 정본이다.
import type { UnavailableBlock } from "@/types";

/** 같은 자리(날짜·시각)인지 — 붙여넣기 병합·날짜 칸 토글·사유 고치기가 블록을 이것으로 찾는다. 사유는 자리에 넣지 않는다. */
export function blockKey(block: Pick<UnavailableBlock, "date" | "startTime" | "endTime">): string {
  return `${block.date}|${block.startTime ?? ""}|${block.endTime ?? ""}`;
}

/** 날짜순, 같은 날은 종일이 먼저·그다음 시작 시각순. */
export function sortBlocks(blocks: readonly UnavailableBlock[]): UnavailableBlock[] {
  return [...blocks].sort((a, b) =>
    a.date.localeCompare(b.date) || (a.startTime ?? "").localeCompare(b.startTime ?? ""));
}

/** '불가 N일'의 N — 블록 수가 아니라 날짜 수다(같은 날 시간 구간 둘은 하루). */
export function unavailableDateCount(blocks: readonly UnavailableBlock[]): number {
  return new Set(blocks.map((block) => block.date)).size;
}

/** 목록·자세히 보기의 시간 — "종일" 또는 "14:00–18:00". */
export function blockTimeLabel(block: UnavailableBlock): string {
  return block.startTime === undefined || block.endTime === undefined
    ? "종일"
    : `${block.startTime}–${block.endTime}`;
}

/** 날짜("YYYY-MM-DD") → "12일(목)". */
export function dayLabel(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const weekday = "일월화수목금토"[new Date(year, month - 1, day).getDay()];
  return `${day}일(${weekday})`;
}
