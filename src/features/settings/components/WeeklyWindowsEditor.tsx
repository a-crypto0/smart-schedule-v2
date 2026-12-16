// src/features/settings/components/WeeklyWindowsEditor.tsx
// 요일별 가능 시간대 편집기 — 지원인력 상시 가용성과 대상자 이용 가능 시간대가 함께 쓴다(같은 WeeklyWindows).
//
// ⚠️ '시간대 지정' 해제(미설정 = 언제든 가능)와 요일 체크 해제(그 요일 불가)를 화면이 따로 보여 준다 —
// "다 지웠으니 제약이 없어졌겠지"라는 오해를 막는다. 세 상태의 뜻은 `src/types/availability.ts` 머리 주석이 정본이다.
"use client";
import { useId } from "react";
import { Button } from "@/components/ui/Button";
import type { TimeWindow, WeeklyWindows } from "@/types";
import { TimeInput } from "@/components/ui/TimeInput";
import { MAX_WINDOWS_PER_DAY } from "@/domain/availability/availability";
import { WEEKDAY_LABELS } from "@/constants";

const DEFAULT_WINDOW: TimeWindow = { startTime: "09:00", endTime: "18:00" };
// 시각 칸 — 5.5rem(글자 + 시계 단추가 들어가는 최소)부터 7rem까지. 좁은 화면에서 줄어들되 글자가 잘리지 않고, 지우기(×)가 다음 줄로 간다.
// 너비는 감싸는 칸이 정한다 — `.settings-input`의 w-full이 입력칸에 붙은 너비 유틸리티를 덮어쓴다(globals.css의 @layer 밖 정의).
const TIME_FIELD_BOX = "min-w-[5.5rem] max-w-[7rem] flex-1";

interface Props {
  value: WeeklyWindows | undefined;
  onChange: (next: WeeklyWindows | undefined) => void;
  disabled?: boolean;
  /** 미설정 상태를 뭐라고 부를지 — 인력은 "언제든 근무 가능", 대상자는 "언제든 이용 가능". */
  unsetLabel: string;
}

export function WeeklyWindowsEditor({ value, onChange, disabled, unsetLabel }: Props) {
  const enabledId = useId();
  const isUnset = value === undefined;

  const setDay = (dow: number, windows: TimeWindow[] | undefined) => {
    const next: WeeklyWindows = { ...(value ?? {}) };
    if (windows === undefined) delete next[dow];
    else next[dow] = windows;
    onChange(next);
  };

  return (
    <div className="space-y-3">
      <label className="flex items-start gap-2 text-sm" htmlFor={enabledId}>
        <input
          id={enabledId}
          type="checkbox"
          className="mt-1"
          checked={!isUnset}
          disabled={disabled}
          onChange={(event) => {
            // 켜면 평일 기본값으로 시작한다(빈 객체로 시작하면 전 요일 불가가 된다).
            onChange(event.target.checked
              ? { 1: [DEFAULT_WINDOW], 2: [DEFAULT_WINDOW], 3: [DEFAULT_WINDOW], 4: [DEFAULT_WINDOW], 5: [DEFAULT_WINDOW] }
              : undefined);
          }}
        />
        <span>
          <span className="font-medium">시간대 지정</span>
          <span className="block text-xs text-muted-foreground">
            {isUnset ? `해제 상태 — ${unsetLabel}` : "체크한 요일의 지정 구간에서만 가능합니다."}
          </span>
        </span>
      </label>

      {/* 요일 카드는 폭만큼 가로로 늘어놓는다(열 최소 20rem — 대상자 편집기·근무 불가 화면 어디서나 칸 폭에 맞춘다). */}
      {!isUnset && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] items-start gap-2">
          {WEEKDAY_LABELS.map((label, dow) => {
            const windows = value?.[dow];
            const enabled = windows !== undefined;
            return (
              <div key={dow} className="rounded-lg border border-gray-200 px-3 py-2">
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1.5 text-sm font-medium w-16">
                    <input
                      type="checkbox"
                      checked={enabled}
                      disabled={disabled}
                      onChange={(event) => setDay(dow, event.target.checked ? [DEFAULT_WINDOW] : undefined)}
                      aria-label={`${label}요일 가능`}
                    />
                    {label}
                  </label>
                  {!enabled && <span className="text-xs text-muted-foreground">불가</span>}
                  {enabled && windows.length < MAX_WINDOWS_PER_DAY && (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={disabled}
                      className="ml-auto"
                      onClick={() => setDay(dow, [...windows, DEFAULT_WINDOW])}
                    >
                      구간 추가
                    </Button>
                  )}
                </div>

                {enabled && (
                  <div className="mt-2 space-y-1.5">
                    {windows.map((window, index) => (
                      <TimeWindowRow
                        key={index}
                        dayLabel={label}
                        index={index}
                        window={window}
                        disabled={disabled}
                        onChange={(next) => setDay(dow, windows.map((w, i) => (i === index ? next : w)))}
                        onRemove={windows.length > 1 ? () => setDay(dow, windows.filter((_, i) => i !== index)) : undefined}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** 한 요일의 구간 한 줄 — 시작 ~ 종료(24시간제), 구간이 둘 이상이면 지우기. */
function TimeWindowRow({ dayLabel, index, window, disabled, onChange, onRemove }: {
  dayLabel: string;
  index: number;
  window: TimeWindow;
  disabled?: boolean;
  onChange: (next: TimeWindow) => void;
  onRemove?: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-sm">
      <div className={TIME_FIELD_BOX}>
        <TimeInput
          allowEndOfDay
          className="settings-input"
          value={window.startTime}
          disabled={disabled}
          aria-label={`${dayLabel}요일 ${index + 1}번째 구간 시작`}
          onChange={(value) => onChange({ ...window, startTime: value })}
        />
      </div>
      <span className="text-muted-foreground">~</span>
      <div className={TIME_FIELD_BOX}>
        <TimeInput
          allowEndOfDay
          className="settings-input"
          value={window.endTime}
          disabled={disabled}
          aria-label={`${dayLabel}요일 ${index + 1}번째 구간 종료`}
          onChange={(value) => onChange({ ...window, endTime: value })}
        />
      </div>
      {onRemove && (
        <button
          type="button"
          disabled={disabled}
          className="w-9 h-9 text-gray-400 hover:text-red-500"
          aria-label={`${dayLabel}요일 ${index + 1}번째 구간 삭제`}
          onClick={onRemove}
        >
          ×
        </button>
      )}
    </div>
  );
}
