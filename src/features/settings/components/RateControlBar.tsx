// src/features/settings/components/RateControlBar.tsx
"use client";
import { NumberInput } from "@/components/ui/NumberInput";
import { Button } from "@/components/ui/Button";

interface RateControlBarProps {
  defaultRate: string;
  onDefaultRateChange: (value: string) => void;
  defaultRateLabel: string;       // 예: "기본 시급" / "기본 단가(시급)"
  totalLabel: string;             // 예: "총 월 지급액" / "총 월 비용"
  /** 화면 달 요약이나 그 달 시급을 아직 못 받았으면 null — 옛 달 합계를 새 달 머리글 아래 두지 않는다. */
  totalAmount: number | null;
  dirty: boolean;
  saving: boolean;
  /** 화면 달 요약과 그 달 시급을 다 받았고 기록이 있을 때만 true — 불러오는 중·실패 뒤에 옛 달 명세서가 나가던 사고(A6-002). */
  canDownloadCsv: boolean;
  onSave: () => void;
  onDownloadCsv: () => void;
  /** 이번 달 시급이 비어 있을 때 전월 저장분을 폼에 채우는 버튼 (선택) */
  showLoadPreviousMonth?: boolean;
  loadingPreviousMonth?: boolean;
  onLoadPreviousMonth?: () => void;
}

export function RateControlBar({
  defaultRate,
  onDefaultRateChange,
  defaultRateLabel,
  totalLabel,
  totalAmount,
  dirty,
  saving,
  canDownloadCsv,
  onSave,
  onDownloadCsv,
  showLoadPreviousMonth,
  loadingPreviousMonth,
  onLoadPreviousMonth,
}: RateControlBarProps) {
  return (
    <div className="rounded-xl border border-border bg-muted/30 p-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label className="settings-label">{defaultRateLabel}</label>
            <div className="mt-1 flex items-center gap-1.5">
              <NumberInput
                value={defaultRate}
                onChange={onDefaultRateChange}
                placeholder="예: 12,000"
                className="settings-input w-36 text-right"
                aria-label={defaultRateLabel}
              />
              <span className="whitespace-nowrap text-sm text-muted-foreground">원/시간</span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              개별 시급을 비워두면 기본 시급이 적용됩니다
            </p>
          </div>
          <div>
            <p className="settings-label">{totalLabel}</p>
            <p className="mt-1 text-2xl font-bold text-primary">
              {totalAmount === null ? "—" : `${totalAmount.toLocaleString()}원`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {dirty && (
            <span className="text-xs font-medium text-amber-600">저장되지 않음</span>
          )}
          {showLoadPreviousMonth && onLoadPreviousMonth && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onLoadPreviousMonth}
              disabled={loadingPreviousMonth}
              title="지난달에 저장한 시급을 이번 달 입력칸에 채웁니다"
            >
              {loadingPreviousMonth ? "불러오는 중…" : "전월 값 불러오기"}
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" onClick={onDownloadCsv} disabled={!canDownloadCsv}>
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v12m0 0l4-4m-4 4l-4-4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" />
            </svg>
            CSV
          </Button>
          <Button type="button" size="sm" onClick={onSave} disabled={saving || !dirty}>
            {saving ? "저장 중…" : "시급 저장"}
          </Button>
        </div>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        시급은 <span className="font-medium text-foreground">월 단위로 저장</span>됩니다. 다른 달의 시급을 바꿔도 이번 달 기록은 그대로 유지됩니다.
      </p>
    </div>
  );
}
