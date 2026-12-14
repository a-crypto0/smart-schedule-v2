// src/features/settings/components/ScheduleRecalcNotice.tsx
// '영향 받는 근무' 알림(설계 E32 — D6-03) — 공휴일·자정 분할을 바꾼 뒤 이미 저장된 근무의 가산이 낡았는지 세고(누를 때만) 다시 계산한다.
// 무엇이 바뀌었는지는 부르는 화면이 `children`으로 쓴다(`HolidayRecalcNotice`·`ClientSplitRecalcNotice`).
"use client";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import type { ScheduleRecalcInput, ScheduleRecalcPreview } from "@/domain/schedule/scheduleRecalcApi";
import { useRecalcNotice } from "@/features/settings/hooks/useRecalcNotice";

const byServiceText = (preview: ScheduleRecalcPreview) =>
  Object.entries(preview.byService).map(([service, count]) => `${service} ${count}건`).join(" · ");

export function ScheduleRecalcNotice({
  label,
  input,
  onClose,
  children,
}: {
  label: string;
  /** null이면 셀 것이 없다(세기 단추를 막는다) */
  input: ScheduleRecalcInput | null;
  onClose: () => void;
  children: ReactNode;
}) {
  const { preview, result, busy, runPreview, runApply } = useRecalcNotice(input);
  return (
    <section aria-label={label} className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
      <div className="flex items-start justify-between gap-2">
        <h4 className="font-medium">{label}</h4>
        <button type="button" onClick={onClose} className="shrink-0 text-xs text-amber-800 underline">닫기</button>
      </div>
      <div className="space-y-1">{children}</div>
      {result ? (
        <p role="status">
          근무 {result.updatedCount}건을 다시 계산했습니다.
          {result.skippedCount > 0 && ` 그 사이 다른 사람이 고친 ${result.skippedCount}건은 건너뛰었습니다 — 다시 세어 확인하세요.`}
        </p>
      ) : preview ? (
        preview.changeCount > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <p role="status">이미 저장된 근무 {preview.changeCount}건의 가산(또는 실근무)이 달라집니다 — {byServiceText(preview)}.</p>
            <Button size="sm" onClick={runApply} disabled={busy !== null}>
              {busy === "apply" ? "다시 계산하는 중…" : `${preview.changeCount}건 다시 계산`}
            </Button>
          </div>
        ) : (
          <p role="status">다시 계산할 근무가 없습니다 — 저장된 값이 지금 규칙과 같습니다.</p>
        )
      ) : (
        <Button size="sm" variant="secondary" onClick={runPreview} disabled={input === null || busy !== null}>
          {busy === "preview" ? "세는 중…" : "영향 받는 근무 세기"}
        </Button>
      )}
    </section>
  );
}
