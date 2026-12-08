// src/features/settings/components/availability/availabilityView.ts
// 근무 불가 화면의 표시 계산 — 블록 이름표·날짜 수·'이달 한눈에' 표의 행·모바일 날짜별 목록·날짜 칸 토글.
// 저장 모양(`workerAvailability/{YYYY-MM}.byWorker.{uid}` = 블록 배열, 시각 없으면 종일)은 `src/types/availability.ts`가 정본이다.
import type { UnavailableBlock, Worker } from "@/types";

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

/** "14:00" → "14", "09:30" → "9:30" — 좁은 칸용. */
function shortTime(time: string): string {
  const [hour, minute] = time.split(":");
  return minute === "00" ? String(Number(hour)) : `${Number(hour)}:${minute}`;
}

/** 표 칸의 짧은 이름표 — "종일" 또는 "14–18". 같은 날 여러 건이면 첫 건에 "+N". 사유는 싣지 않는다(화면 공유·인쇄 — 사유는 눌러서 본다). */
export function cellLabel(blocks: readonly UnavailableBlock[]): string {
  if (blocks.length === 0) return "";
  const [first] = sortBlocks(blocks);
  const head = first.startTime === undefined || first.endTime === undefined
    ? "종일"
    : `${shortTime(first.startTime)}–${shortTime(first.endTime)}`;
  return blocks.length > 1 ? `${head} +${blocks.length - 1}` : head;
}

/** 날짜("YYYY-MM-DD") → "12일(목)". */
export function dayLabel(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const weekday = "일월화수목금토"[new Date(year, month - 1, day).getDay()];
  return `${day}일(${weekday})`;
}

export interface OverviewRow {
  worker: Worker;
  /** 날짜 → 그날의 블록(정렬). 블록이 없는 날은 키가 없다. */
  byDate: Map<string, UnavailableBlock[]>;
  dateCount: number;
}

function groupByDate(blocks: readonly UnavailableBlock[]): Map<string, UnavailableBlock[]> {
  const byDate = new Map<string, UnavailableBlock[]>();
  for (const block of sortBlocks(blocks)) {
    const list = byDate.get(block.date);
    if (list) list.push(block);
    else byDate.set(block.date, [block]);
  }
  return byDate;
}

/**
 * '이달 한눈에' 표의 행 — 그 달 근무 불가가 있는 인력만, 이름순. 목록(`workers`)에 없는 키(사용 중지 등 — 서버가 이미 뺀다)는 그리지 않는다.
 */
export function buildOverviewRows(
  byWorker: Record<string, UnavailableBlock[]>,
  workers: readonly Worker[],
): OverviewRow[] {
  return workers
    .filter((worker) => (byWorker[worker.id] ?? []).length > 0)
    .map((worker) => {
      const blocks = byWorker[worker.id];
      return { worker, byDate: groupByDate(blocks), dateCount: unavailableDateCount(blocks) };
    })
    .sort((a, b) => a.worker.name.localeCompare(b.worker.name, "ko"));
}

export interface DateEntry {
  date: string;
  items: Array<{ worker: Worker; block: UnavailableBlock }>;
}

/** 모바일 '날짜별 목록' — 근무 불가가 있는 날만 날짜순, 그날 안에서는 이름·시각순. */
export function buildDateEntries(
  byWorker: Record<string, UnavailableBlock[]>,
  workers: readonly Worker[],
): DateEntry[] {
  const byDate = new Map<string, DateEntry["items"]>();
  for (const row of buildOverviewRows(byWorker, workers)) {
    for (const [date, blocks] of row.byDate) {
      const items = byDate.get(date) ?? [];
      items.push(...blocks.map((block) => ({ worker: row.worker, block })));
      byDate.set(date, items);
    }
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, items]) => ({ date, items }));
}

/** 날짜 칸을 눌렀을 때 새로 표시할 블록의 틀 — 시각이 없으면 종일. */
export interface BlockTemplate {
  startTime?: string;
  endTime?: string;
  reason: string;
}

/** 그날 틀과 같은 자리(날짜·시각)의 블록이 있는가 — 날짜 칸의 눌림 표시. */
export function hasTemplateBlock(blocks: readonly UnavailableBlock[], date: string, template: BlockTemplate): boolean {
  const key = blockKey({ date, startTime: template.startTime, endTime: template.endTime });
  return blocks.some((block) => blockKey(block) === key);
}

/**
 * 날짜 칸 토글 — 그날 틀과 같은 자리의 블록이 있으면 지우고(사유와 무관), 없으면 틀대로 넣는다.
 * 사유가 빈 칸이면 사유 없이 넣는다.
 */
export function toggleTemplateBlock(
  blocks: readonly UnavailableBlock[],
  date: string,
  template: BlockTemplate,
): UnavailableBlock[] {
  const key = blockKey({ date, startTime: template.startTime, endTime: template.endTime });
  if (blocks.some((block) => blockKey(block) === key)) {
    return blocks.filter((block) => blockKey(block) !== key);
  }
  const reason = template.reason.trim();
  return sortBlocks([
    ...blocks,
    {
      date,
      ...(template.startTime !== undefined && template.endTime !== undefined
        && { startTime: template.startTime, endTime: template.endTime }),
      ...(reason !== "" && { reason }),
    },
  ]);
}

/** 한 블록의 사유를 바꾼다(빈 칸이면 사유를 뺀다). 자리는 그대로. */
export function withBlockReason(
  blocks: readonly UnavailableBlock[],
  key: string,
  reason: string,
): UnavailableBlock[] {
  const trimmed = reason.trim();
  return blocks.map((block) => {
    if (blockKey(block) !== key) return block;
    const next: UnavailableBlock = { ...block };
    delete next.reason;
    return trimmed === "" ? next : { ...next, reason: trimmed };
  });
}

/** 한 블록을 지운다. */
export function withoutBlock(blocks: readonly UnavailableBlock[], key: string): UnavailableBlock[] {
  return blocks.filter((block) => blockKey(block) !== key);
}
