// src/features/settings/components/availability/AvailabilityOverview.tsx
// '이달 한눈에' — 행 = 그 달 근무 불가가 있는 지원인력, 열 = 날짜. 칸에는 '종일'·'14–18'만 두고 사유는 칸을 눌러 본다
// (화면 공유·인쇄 때 사유가 그대로 보이지 않게 — 설계 D4-07). 모바일은 날짜별 목록(읽기만)이다 — 적고 고치는 것은 컴퓨터 화면에서.
"use client";
import { useMemo, useState } from "react";
import { daysInMonth, pad2 } from "@/domain/shared/dateHelpers";
import type { UnavailableBlock, Worker } from "@/types";
import { blockTimeLabel, dayLabel } from "@/domain/availability/unavailableBlocks";
import {
  buildDateEntries,
  buildOverviewRows,
  cellLabel,
  type OverviewRow,
} from "./availabilityView";

interface Props {
  year: number;
  month: number;
  workers: Worker[];
  blocksByWorker: Record<string, UnavailableBlock[]>;
  /** 이 달 데이터를 받았는가 — 받기 전에는 '없음'이라고 말하지 않는다. */
  ready: boolean;
  /** 이름을 누르면 그 사람의 '한 사람씩' 보기로. */
  onOpenWorker: (workerId: string) => void;
}

function reasonText(block: UnavailableBlock): string {
  return block.reason ?? "사유 없음";
}

type Picked = { workerId: string; date: string } | null;

/** 컴퓨터 화면의 표 — 칸을 누르면 아래에 그날 사유를 펼친다. */
function OverviewTable({ year, month, rows, picked, setPicked, onOpenWorker }: {
  year: number;
  month: number;
  rows: OverviewRow[];
  picked: Picked;
  setPicked: (next: Picked) => void;
  onOpenWorker: (workerId: string) => void;
}) {
  const dates = useMemo(
    () => Array.from({ length: daysInMonth(year, month) }, (_, index) => `${year}-${pad2(month)}-${pad2(index + 1)}`),
    [year, month],
  );
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200">
      <table className="text-xs border-collapse">
        <caption className="sr-only">{month}월 근무 불가 — 지원인력별 날짜</caption>
        <thead>
          <tr className="bg-gray-50">
            <th scope="col" className="sticky left-0 z-10 bg-gray-50 px-2 py-1 text-left font-medium min-w-[7rem]">지원인력</th>
            {dates.map((date) => {
              const dow = new Date(year, month - 1, Number(date.slice(8))).getDay();
              return (
                <th
                  key={date}
                  scope="col"
                  className={`px-0.5 py-1 font-normal min-w-[2.75rem] ${dow === 0 ? "text-red-600" : dow === 6 ? "text-blue-600" : ""}`}
                >
                  {Number(date.slice(8))}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.worker.id} className="border-t border-gray-100">
              <th scope="row" className="sticky left-0 z-10 bg-white px-2 py-1 text-left font-normal whitespace-nowrap">
                <button type="button" className="hover:underline" onClick={() => onOpenWorker(row.worker.id)}>
                  {row.worker.name}
                </button>
                <span className="ml-1 text-red-500">불가 {row.dateCount}일</span>
              </th>
              {dates.map((date) => {
                const dayBlocks = row.byDate.get(date);
                if (!dayBlocks) return <td key={date} />;
                const fullDay = dayBlocks.some((block) => block.startTime === undefined);
                const isPicked = picked?.workerId === row.worker.id && picked.date === date;
                return (
                  <td key={date} className="p-0.5">
                    <button
                      type="button"
                      aria-label={`${row.worker.name} ${dayLabel(date)} 근무 불가`}
                      aria-pressed={isPicked}
                      onClick={() => setPicked(isPicked ? null : { workerId: row.worker.id, date })}
                      className={`w-full rounded px-0.5 py-1 whitespace-nowrap ${
                        fullDay ? "bg-red-100 text-red-700" : "bg-amber-50 text-amber-800"
                      } ${isPicked ? "ring-2 ring-blue-400" : ""}`}
                    >
                      {cellLabel(dayBlocks)}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 누른 칸의 사유. */
function PickedDetail({ month, picked, rows }: { month: number; picked: Picked; rows: OverviewRow[] }) {
  const row = picked ? rows.find((candidate) => candidate.worker.id === picked.workerId) : undefined;
  if (!picked || !row) {
    return <p className="text-xs text-muted-foreground">칸을 누르면 사유가 보입니다. 이름을 누르면 그 사람의 근무 불가를 적고 고칠 수 있습니다.</p>;
  }
  return (
    <div role="region" aria-label="근무 불가 사유" className="rounded-md border border-gray-200 px-3 py-2 text-sm">
      <p className="font-medium">{month}월 {dayLabel(picked.date)} · {row.worker.name}</p>
      <ul className="mt-1 space-y-0.5">
        {(row.byDate.get(picked.date) ?? []).map((block) => (
          <li key={`${block.startTime ?? ""}-${block.endTime ?? ""}`}>
            {blockTimeLabel(block)} · <span className={block.reason ? "" : "text-muted-foreground"}>{reasonText(block)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AvailabilityOverview({ year, month, workers, blocksByWorker, ready, onOpenWorker }: Props) {
  const [picked, setPicked] = useState<Picked>(null);
  const rows = useMemo(() => buildOverviewRows(blocksByWorker, workers), [blocksByWorker, workers]);
  const dateEntries = useMemo(() => buildDateEntries(blocksByWorker, workers), [blocksByWorker, workers]);

  if (!ready) return null;
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground py-8 text-center">{month}월에 근무 불가가 적힌 지원인력이 없습니다.</p>;
  }

  return (
    <>
      <div className="hidden md:block space-y-3">
        <OverviewTable
          year={year}
          month={month}
          rows={rows}
          picked={picked}
          setPicked={setPicked}
          onOpenWorker={onOpenWorker}
        />
        <PickedDetail month={month} picked={picked} rows={rows} />
      </div>

      <ul className="md:hidden space-y-3" aria-label={`${month}월 근무 불가 날짜별`}>
        {dateEntries.map(({ date, items }) => (
          <li key={date} className="rounded-lg border border-gray-200 px-3 py-2">
            <p className="text-sm font-medium">{dayLabel(date)}</p>
            <ul className="mt-1 space-y-0.5 text-sm">
              {items.map(({ worker, block }) => (
                <li key={`${worker.id}-${block.startTime ?? ""}`}>
                  {worker.name} · {blockTimeLabel(block)} · <span className={block.reason ? "" : "text-muted-foreground"}>{reasonText(block)}</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </>
  );
}
