// src/features/settings/components/AvailabilityPasteBox.tsx
// 카톡·문자로 받은 근무 불가 사정을 붙여넣어 해석하고, **한 행씩 확인해** 저장한다.
//
// ⚠️ 해석 결과를 자동으로 저장하지 않는다. 화면이 "이 문장 → 이 날짜"를 나란히 보여주고,
// 사람이 고른 행만 저장한다. 모델이 잘못 읽은 날짜가 조용히 들어가면 근무표를 다 짠 뒤에야
// 발견하고, 그 시점에는 어디서 틀렸는지 되짚을 수 없다.
//
// ⚠️ 이름이 안 잡힌 행(workerId === null)은 사람이 직접 고르기 전에는 저장할 수 없다.
// 동명이인을 조용히 찍으면 엉뚱한 사람의 근무가 빠진다.
//
// ⚠️ 저장되는 사유는 행의 '사유' 칸 값뿐이다(B5-010). 모델이 쓴 사유를 보이지 않은 채 저장하면 붙여 넣은 글의
// 사정(병명 등)이 관리자·사회복지사 모두가 읽는 문서에 남는다. 사람이 보고 고치거나 지운 값만 남긴다.
"use client";
import { useMemo, useState } from "react";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/Button";
import { parseAvailabilityText } from "@/services/ai-parse.service";
import {
  MAX_PARSE_INPUT_LENGTH,
  resolveEntries,
  withReviewedReason,
  type ResolvedEntry,
} from "@/domain/availability/parseSchema";
import { MAX_UNAVAILABLE_REASON_LENGTH } from "@/domain/availability/availability";
import { describeDateSpec } from "@/domain/availability/relativeDate";
import { AI_SEND_PRIVACY_NOTICE } from "@/domain/shared/aiCandidates";
import type { UnavailableBlock, Worker } from "@/types";
import { apiErrorText } from "@/domain/shared/apiErrorCodes";

interface Props {
  year: number;
  month: number;
  workers: Worker[];
  /** 확정한 행을 인력별로 넘긴다. 화면이 기존 목록에 합쳐 저장한다. */
  onConfirm: (byWorker: Map<string, UnavailableBlock[]>) => Promise<void>;
}

/** 검토 행 — 해석 결과 + 사람이 바꾼 것(인력 선택, 제외 여부, 사유). */
interface ReviewRow extends ResolvedEntry {
  key: string;
  chosenWorkerId: string | null;
  included: boolean;
  /** 저장할 사유 — 모델의 짧은 사유로 시작하고 사람이 고치거나 지운다. 저장은 이 값만 쓴다. */
  reasonDraft: string;
}

/** 저장할 때 무엇이 남는지 — 붙여 넣은 글이 아니라 확인한 행의 날짜·시간·사유 칸만(B5-010). */
const AVAILABILITY_SAVE_NOTICE =
  "저장하면 확인한 행의 날짜·시간과 ‘사유’ 칸만 남습니다. 사유는 고치거나 지울 수 있습니다.";

const PLACEHOLDER = `받은 문자를 그대로 붙여넣으세요. 예:

김OO 선생님 — 이번 달 15일, 20일은 병원이라 안 됩니다.
셋째 주 화요일과 목요일은 오후만 가능해요.`;

export function AvailabilityPasteBox({ year, month, workers, onConfirm }: Props) {
  const [text, setText] = useState("");
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [rows, setRows] = useState<ReviewRow[] | null>(null);

  const candidates = useMemo(
    () => workers.map((worker) => ({ id: worker.id, name: worker.name })),
    [workers],
  );

  const handleParse = async () => {
    setParsing(true);
    try {
      const result = await parseAvailabilityText({ text, year, month, candidates });
      const resolved = resolveEntries(result.entries, year, month);
      setRows(resolved.map((entry, index) => ({
        ...entry,
        key: `row-${index}`,
        chosenWorkerId: entry.workerId,
        // 해석된 날짜가 없는 행은 저장할 것이 없으므로 기본 제외한다.
        included: entry.resolvedDates.length > 0,
        reasonDraft: entry.reason ?? "",
      })));
      if (resolved.length === 0) toast("근무 불가 내용을 찾지 못했습니다.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "해석에 실패했습니다.");
    } finally {
      setParsing(false);
    }
  };

  const ready = (rows ?? []).filter(
    (row) => row.included && row.chosenWorkerId !== null && row.blocks.length > 0,
  );

  const handleConfirm = async () => {
    if (ready.length === 0) return;
    setSaving(true);
    try {
      const byWorker = new Map<string, UnavailableBlock[]>();
      for (const row of ready) {
        const workerId = row.chosenWorkerId!;
        byWorker.set(workerId, [...(byWorker.get(workerId) ?? []), ...withReviewedReason(row.blocks, row.reasonDraft)]);
      }
      await onConfirm(byWorker);
      setRows(null);
      setText("");
    } catch (error) {
      toast.error(apiErrorText(error, "저장하지 못했습니다."));
    } finally {
      setSaving(false);
    }
  };

  const update = (key: string, patch: Partial<ReviewRow>) => {
    setRows((prev) => prev?.map((row) => (row.key === key ? { ...row, ...patch } : row)) ?? null);
  };

  return (
    <section className="rounded-lg border border-gray-200 p-3 space-y-2">
      <div>
        <h4 className="text-sm font-semibold">문자 붙여넣기</h4>
        <p className="text-xs text-muted-foreground mt-0.5">
          받은 내용을 그대로 붙여넣으면 날짜·시간을 뽑아 줍니다.
          <strong> 확인한 행만 저장</strong>되며, 저장 전에는 아무것도 바뀌지 않습니다.
        </p>
        <p className="text-xs text-muted-foreground mt-0.5">‘해석하기’를 누르면 붙여 넣은 글과, 글에 이름이 나온 지원인력의 이름을 구글 AI(Gemini)로 보내 읽게 합니다. {AI_SEND_PRIVACY_NOTICE} {AVAILABILITY_SAVE_NOTICE}</p>
      </div>

      <textarea
        className="form-input w-full text-sm"
        rows={4}
        value={text}
        maxLength={MAX_PARSE_INPUT_LENGTH}
        placeholder={PLACEHOLDER}
        onChange={(event) => setText(event.target.value)}
        aria-label="근무 불가 사정 붙여넣기"
      />

      <div className="flex items-center gap-2">
        <Button size="sm" disabled={parsing || text.trim().length === 0} onClick={handleParse}>
          {parsing ? "해석 중..." : "해석하기"}
        </Button>
        <span className="text-xs text-muted-foreground">
          {text.length}/{MAX_PARSE_INPUT_LENGTH}자
        </span>
      </div>

      {rows !== null && rows.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-gray-700">해석 결과 {rows.length}건 — 확인해주세요</p>
          {rows.map((row) => (
            <ReviewRowCard key={row.key} row={row} workers={workers} onChange={(patch) => update(row.key, patch)} />
          ))}

          <div className="flex items-center gap-2">
            <Button size="sm" disabled={saving || ready.length === 0} onClick={handleConfirm}>
              {saving ? "저장 중..." : `확인한 ${ready.length}건 저장`}
            </Button>
            <Button variant="secondary" size="sm" disabled={saving} onClick={() => setRows(null)}>
              해석 결과 버리기
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

/** 검토 행 하나 — 원문, 저장 여부·지원인력, 날짜·시간, 저장할 사유. */
function ReviewRowCard({ row, workers, onChange }: {
  row: ReviewRow;
  workers: Worker[];
  onChange: (patch: Partial<ReviewRow>) => void;
}) {
  const unresolved = row.chosenWorkerId === null;
  const noDates = row.resolvedDates.length === 0;
  return (
    <div
      className={`rounded border px-2 py-2 text-xs space-y-1.5 ${
        noDates ? "border-red-200 bg-red-50" : "border-gray-200"
      }`}
    >
      {/* 원문 — 사람이 검증하는 유일한 근거다. 항상 보여준다. */}
      <p className="text-gray-500 italic">“{row.sourceText}”</p>

      <div className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={row.included}
          disabled={noDates}
          onChange={(event) => onChange({ included: event.target.checked })}
          aria-label="이 항목 저장"
        />
        <select
          className={`form-select h-8 py-0 text-xs ${unresolved ? "border-amber-400" : ""}`}
          value={row.chosenWorkerId ?? ""}
          onChange={(event) => onChange({ chosenWorkerId: event.target.value || null })}
          aria-label="지원인력 선택"
        >
          <option value="">— 선택 ({row.workerLabel}) —</option>
          {workers.map((worker) => (
            <option key={worker.id} value={worker.id}>{worker.name}</option>
          ))}
        </select>
      </div>

      <div className="text-gray-600">
        <span>{row.dates.map(describeDateSpec).join(", ")}</span>
        <span className="mx-1 text-gray-300">→</span>
        {noDates ? (
          <span className="text-red-600">이 달에 해당하는 날이 없습니다</span>
        ) : (
          <span>
            {row.resolvedDates.map((date) => date.slice(5)).join(", ")}
            {row.startTime !== undefined && (
              <span className="ml-1 text-gray-500">
                {row.polarity === "availableOnly"
                  ? `(${row.startTime}~${row.endTime}만 가능 → 그 밖 불가)`
                  : `(${row.startTime}~${row.endTime} 불가)`}
              </span>
            )}
            {row.startTime === undefined && <span className="ml-1 text-gray-500">(종일)</span>}
          </span>
        )}
      </div>

      {/* 저장되는 사유는 이 칸 그대로다 — 보이지 않는 사유는 저장하지 않는다(B5-010). */}
      <label className="flex items-center gap-2 text-gray-600">
        <span className="shrink-0">사유</span>
        <input
          className="form-input h-8 py-0 text-xs flex-1"
          value={row.reasonDraft}
          maxLength={MAX_UNAVAILABLE_REASON_LENGTH}
          placeholder="비워 두면 사유 없이 저장"
          onChange={(event) => onChange({ reasonDraft: event.target.value })}
          aria-label="저장할 사유"
        />
      </label>

      {unresolved && !noDates && (
        <p className="text-amber-700">
          이름을 특정하지 못했습니다. 지원인력을 직접 고르면 저장할 수 있습니다.
        </p>
      )}
    </div>
  );
}
