// src/features/settings/components/WeeklyWindowsEditor.tsx
// 요일별 가능 시간대 편집기 — 지원인력 상시 가용성과 대상자 이용 가능 시간대가 함께 쓴다.
// 두 값이 같은 자료구조(WeeklyWindows)라 편집기도 하나면 된다.
//
// ⚠️ 화면이 반드시 구분해 보여줘야 하는 상태가 셋이다.
//   미설정(제약 없음)  = windows === undefined  → "언제든 가능"
//   요일 체크 해제      = 그 요일 키가 없음      → "그 요일 불가"
//   구간 지정          = 그 구간만 가능
// 사용자가 "다 지웠으니 제약이 없어졌겠지"라고 오해하면 정반대 결과가 나온다.
"use client";
import { useId } from "react";
import { Button } from "@/components/ui/Button";
import type { TimeWindow, WeeklyWindows } from "@/types";
import { TimeInput } from "@/components/ui/TimeInput";
import { MAX_WINDOWS_PER_DAY } from "@/domain/availability/availability";

const WEEKDAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"] as const;
const DEFAULT_WINDOW: TimeWindow = { startTime: "09:00", endTime: "18:00" };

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

      {!isUnset && (
        <div className="space-y-2">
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
                      <div key={index} className="flex items-center gap-1.5 text-sm">
                        <TimeInput
                          allowEndOfDay
                          className="form-input h-9 w-28"
                          value={window.startTime}
                          disabled={disabled}
                          aria-label={`${label}요일 ${index + 1}번째 구간 시작`}
                          onChange={(value) => setDay(dow, windows.map((w, i) =>
                            i === index ? { ...w, startTime: value } : w))}
                        />
                        <span className="text-muted-foreground">~</span>
                        <TimeInput
                          allowEndOfDay
                          className="form-input h-9 w-28"
                          value={window.endTime}
                          disabled={disabled}
                          aria-label={`${label}요일 ${index + 1}번째 구간 종료`}
                          onChange={(value) => setDay(dow, windows.map((w, i) =>
                            i === index ? { ...w, endTime: value } : w))}
                        />
                        {windows.length > 1 && (
                          <button
                            type="button"
                            disabled={disabled}
                            className="w-9 h-9 text-gray-400 hover:text-red-500"
                            aria-label={`${label}요일 ${index + 1}번째 구간 삭제`}
                            onClick={() => setDay(dow, windows.filter((_, i) => i !== index))}
                          >
                            ×
                          </button>
                        )}
                      </div>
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
