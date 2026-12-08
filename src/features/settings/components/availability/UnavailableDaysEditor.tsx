// src/features/settings/components/availability/UnavailableDaysEditor.tsx
// 한 인력의 그 달 근무 불가 — 날짜 칸(누르면 아래 '새로 표시할 때' 틀대로 넣거나 지운다), 그 달 목록(한 건씩 사유 고치기·지우기).
// 사유는 짧은 라벨만(`MAX_UNAVAILABLE_REASON_LENGTH`) — 관리자·사회복지사 전원이 읽는다(B5-022). 저장은 그 인력의 그 달 목록 통째 교체다.
"use client";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { TimeInput } from "@/components/ui/TimeInput";
import { MAX_UNAVAILABLE_REASON_LENGTH } from "@/domain/availability/availability";
import { toMinutes } from "@/domain/schedule/timeMath";
import { daysInMonth, pad2 } from "@/domain/shared/dateHelpers";
import type { UnavailableBlock } from "@/types";
import { WEEKDAY_LABELS } from "@/constants";
import { blockKey, blockTimeLabel, dayLabel, sortBlocks } from "@/domain/availability/unavailableBlocks";
import {
  cellLabel,
  hasTemplateBlock,
  toggleTemplateBlock,
  withBlockReason,
  withoutBlock,
  type BlockTemplate,
} from "./availabilityView";

/** 자주 쓰는 사유 — 누르면 사유 칸에 넣는다. 병명 같은 상세 대신 이 정도로 적게 한다(설계 D4-07). */
export const QUICK_REASONS = ["개인사정", "병원", "교육", "휴가"] as const;

/** 그 달 1일이 무슨 요일인지에 맞춰 앞을 빈칸으로 채운 날짜 격자. */
function buildMonthGrid(year: number, month: number): Array<string | null> {
  const firstDow = new Date(year, month - 1, 1).getDay();
  const cells: Array<string | null> = Array.from({ length: firstDow }, () => null);
  for (let day = 1; day <= daysInMonth(year, month); day += 1) {
    cells.push(`${year}-${pad2(month)}-${pad2(day)}`);
  }
  return cells;
}

/** '새로 표시할 때' 틀 — 날짜 칸을 누르면 이 내용으로 넣는다. */
function TemplateForm({ timed, setTimed, startTime, setStartTime, endTime, setEndTime, timeInvalid, reason, setReason }: {
  timed: boolean;
  setTimed: (value: boolean) => void;
  startTime: string;
  setStartTime: (value: string) => void;
  endTime: string;
  setEndTime: (value: string) => void;
  timeInvalid: boolean;
  reason: string;
  setReason: (value: string) => void;
}) {
  return (
    <div className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2 space-y-2 text-sm">
      <p className="text-xs text-muted-foreground">
        날짜를 누르면 아래 내용으로 표시하고, 같은 시간으로 이미 표시된 날은 지웁니다.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={timed} onChange={(event) => setTimed(event.target.checked)} />
          시간 지정
        </label>
        {timed ? (
          <>
            <TimeInput aria-label="불가 시작" value={startTime} onChange={setStartTime} className="w-20" />
            <span>–</span>
            <TimeInput aria-label="불가 끝" value={endTime} onChange={setEndTime} allowEndOfDay className="w-20" />
          </>
        ) : (
          <span className="text-xs text-muted-foreground">종일</span>
        )}
        {timeInvalid && <span className="text-xs text-red-600">끝이 시작보다 늦어야 합니다</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1">
          사유
          <input
            aria-label="새 근무 불가 사유"
            value={reason}
            maxLength={MAX_UNAVAILABLE_REASON_LENGTH}
            onChange={(event) => setReason(event.target.value)}
            placeholder={`짧게(${MAX_UNAVAILABLE_REASON_LENGTH}자까지)`}
            className="w-40 rounded border border-gray-300 px-2 py-1"
          />
        </label>
        {QUICK_REASONS.map((label) => (
          <Button key={label} variant="secondary" size="sm" onClick={() => setReason(label)}>{label}</Button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        관리자·사회복지사 모두와 본인이 읽습니다. 병명 같은 자세한 사정은 적지 마세요.
      </p>
    </div>
  );
}

/** 날짜 칸 — 종일은 빨강, 시간 지정만 있는 날은 노랑에 시각을 적는다. */
function MonthGrid({ year, month, blocks, template, disabled, onSave }: {
  year: number;
  month: number;
  blocks: UnavailableBlock[];
  template: BlockTemplate;
  disabled: boolean;
  onSave: (next: UnavailableBlock[]) => Promise<boolean>;
}) {
  const blocksByDate = useMemo(() => {
    const map = new Map<string, UnavailableBlock[]>();
    for (const block of blocks) map.set(block.date, [...(map.get(block.date) ?? []), block]);
    return map;
  }, [blocks]);

  return (
    <div className="grid grid-cols-7 gap-1">
      {WEEKDAY_LABELS.map((label) => (
        <div key={label} className="text-center text-xs text-muted-foreground py-1">{label}</div>
      ))}
      {buildMonthGrid(year, month).map((date, index) => {
        if (date === null) return <div key={`pad-${index}`} />;
        const dayBlocks = blocksByDate.get(date) ?? [];
        const fullDay = dayBlocks.some((block) => block.startTime === undefined);
        const partial = !fullDay && dayBlocks.length > 0;
        return (
          <button
            key={date}
            type="button"
            disabled={disabled}
            onClick={() => { void onSave(toggleTemplateBlock(blocks, date, template)); }}
            aria-pressed={hasTemplateBlock(blocks, date, template)}
            className={`h-11 rounded text-sm border disabled:opacity-50 flex flex-col items-center justify-center leading-tight ${
              fullDay
                ? "bg-red-100 border-red-300 text-red-700 font-medium"
                : partial
                  ? "bg-amber-50 border-amber-300 text-amber-800"
                  : "border-gray-200 hover:bg-gray-50"
            }`}
          >
            {Number(date.slice(8))}
            {partial && <span className="text-[10px]">{cellLabel(dayBlocks)}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** 그 달 목록 — 한 건씩 사유를 고치고(칸을 떠나거나 Enter면 저장) 지운다. */
function BlockList({ month, blocks, editable, onSave }: {
  month: number;
  blocks: UnavailableBlock[];
  editable: boolean;
  onSave: (next: UnavailableBlock[]) => Promise<boolean>;
}) {
  /** 고치는 중인 사유(블록 자리 → 글자). */
  const [reasonDrafts, setReasonDrafts] = useState<Record<string, string>>({});

  const dropDraft = (key: string) => setReasonDrafts((prev) => {
    const next = { ...prev };
    delete next[key];
    return next;
  });

  /** 고친 사유를 저장한다 — 바뀐 것이 없으면 보내지 않는다. 저장이 거부되면 고친 글자를 남겨 다시 고치게 한다. */
  const commitReason = async (block: UnavailableBlock) => {
    const key = blockKey(block);
    const draft = reasonDrafts[key];
    if (draft === undefined || draft.trim() === (block.reason ?? "")) {
      dropDraft(key);
      return;
    }
    if (await onSave(withBlockReason(blocks, key, draft))) dropDraft(key);
  };

  return (
    <table className="w-full text-sm">
      <caption className="sr-only">{month}월 근무 불가 목록</caption>
      <thead>
        <tr className="text-left text-xs text-muted-foreground">
          <th className="py-1 font-normal">날짜</th>
          <th className="py-1 font-normal">시간</th>
          <th className="py-1 font-normal">사유</th>
          <th className="py-1" />
        </tr>
      </thead>
      <tbody>
        {sortBlocks(blocks).map((block) => {
          const key = blockKey(block);
          const label = `${dayLabel(block.date)} ${blockTimeLabel(block)}`;
          const value = reasonDrafts[key] ?? block.reason ?? "";
          const tooLong = value.trim().length > MAX_UNAVAILABLE_REASON_LENGTH;
          return (
            <tr key={key} className="border-t border-gray-100">
              <td className="py-1 pr-2 whitespace-nowrap">{dayLabel(block.date)}</td>
              <td className="py-1 pr-2 whitespace-nowrap">{blockTimeLabel(block)}</td>
              <td className="py-1 pr-2">
                <input
                  aria-label={`${label} 사유`}
                  value={value}
                  disabled={!editable}
                  onChange={(event) => setReasonDrafts((prev) => ({ ...prev, [key]: event.target.value }))}
                  onBlur={() => { void commitReason(block); }}
                  onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
                  placeholder="사유 없음"
                  className={`w-full rounded border px-2 py-0.5 ${tooLong ? "border-red-400" : "border-gray-200"}`}
                />
                {tooLong && (
                  <span className="text-xs text-red-600">{MAX_UNAVAILABLE_REASON_LENGTH}자까지 줄여야 저장됩니다</span>
                )}
              </td>
              <td className="py-1 text-right">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!editable}
                  aria-label={`${label} 지우기`}
                  onClick={() => { void onSave(withoutBlock(blocks, key)); }}
                >
                  지우기
                </Button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

interface Props {
  year: number;
  month: number;
  blocks: UnavailableBlock[];
  /** 이 달 데이터를 들고 있고 저장 중이 아닐 때만 true — 아니면 날짜 칸·목록을 막는다. */
  editable: boolean;
  /** 그 달 목록 통째 저장 — 저장했으면 true. */
  onSave: (next: UnavailableBlock[]) => Promise<boolean>;
  onClear: () => void;
}

export function UnavailableDaysEditor({ year, month, blocks, editable, onSave, onClear }: Props) {
  const [reason, setReason] = useState("");
  const [timed, setTimed] = useState(false);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("18:00");

  const timeInvalid = timed && (startTime === "" || endTime === "" || toMinutes(startTime) >= toMinutes(endTime));
  const template: BlockTemplate = timed ? { startTime, endTime, reason } : { reason };

  return (
    <section className="space-y-3">
      <h4 className="text-sm font-semibold">{month}월 근무 불가</h4>
      <TemplateForm
        timed={timed}
        setTimed={setTimed}
        startTime={startTime}
        setStartTime={setStartTime}
        endTime={endTime}
        setEndTime={setEndTime}
        timeInvalid={timeInvalid}
        reason={reason}
        setReason={setReason}
      />
      <MonthGrid
        year={year}
        month={month}
        blocks={blocks}
        template={template}
        disabled={!editable || timeInvalid}
        onSave={onSave}
      />
      {blocks.length > 0 && (
        <div className="space-y-2">
          <BlockList month={month} blocks={blocks} editable={editable} onSave={onSave} />
          <Button variant="secondary" size="sm" disabled={!editable} onClick={onClear}>
            이 달 불가일 모두 지우기
          </Button>
        </div>
      )}
    </section>
  );
}
