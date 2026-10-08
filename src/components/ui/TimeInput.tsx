// src/components/ui/TimeInput.tsx
// 24시간제 시각 입력 — 브라우저 기본 <input type="time">은 OS 언어에 따라 오전/오후로 표시되고
// 속성으로 끌 방법이 없어, 숫자로 받아 "HH:MM"으로 정규화한다. 시계 버튼은 기본 선택기
// (데스크톱 시계·모바일 휠)를 그대로 열고 고른 값만 24시간제 칸에 옮긴다 — 선택기 안의 표기는 기기 설정을 따른다.
"use client";
import { useEffect, useState } from "react";
import type { CSSProperties } from "react";

const PICKER_BUTTON_WIDTH = "2.5rem";
const TIME_INPUT_PATTERN = /^(\d{1,2})(?::?(\d{2}))?$/;

/**
 * "9" → "09:00", "930" → "09:30", "1830" → "18:30", "18:30" → "18:30".
 * 형식이 틀리거나 범위를 벗어나면 null. 24:00은 `allowEndOfDay`일 때만 허용한다(자정까지).
 */
export function parseTimeInput(raw: string, allowEndOfDay = false): string | null {
  const match = TIME_INPUT_PATTERN.exec(raw.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2] ?? "0");
  if (minute > 59) return null;
  if (hour > 24 || (hour === 24 && (!allowEndOfDay || minute !== 0))) return null;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange"> & {
  value: string;
  /** 올바른 시각이면 "HH:MM", 아니면 "" — 빈 값은 각 화면의 기존 검증이 걸러낸다. */
  onChange: (value: string) => void;
  allowEndOfDay?: boolean;
};

export function TimeInput({ value, onChange, allowEndOfDay = false, onBlur, ...props }: Props) {
  const [draft, setDraft] = useState(value);

  // 바깥에서 값이 바뀌면(모달 초기화·프리셋 선택) 입력 중인 글자가 같은 시각이 아닐 때만 덮어쓴다.
  useEffect(() => {
    setDraft((current) => ((parseTimeInput(current, allowEndOfDay) ?? "") === value ? current : value));
  }, [value, allowEndOfDay]);

  const { disabled, style } = props;
  const pickerValue = parseTimeInput(draft) ?? ""; // 기본 선택기는 24:00을 못 받는다

  return (
    <div className="relative">
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        maxLength={5}
        placeholder="예: 09:00"
        {...props}
        style={{ ...style, paddingRight: PICKER_BUTTON_WIDTH } as CSSProperties}
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
          onChange(parseTimeInput(event.target.value, allowEndOfDay) ?? "");
        }}
        onBlur={(event) => {
          const parsed = parseTimeInput(draft, allowEndOfDay);
          if (parsed) setDraft(parsed);
          onBlur?.(event);
        }}
      />
      {/* 투명한 기본 시각 입력을 시계 아이콘 위에 겹친다 — 모바일은 탭하면 휠이 바로 뜨고,
          데스크톱 Chrome은 칸 클릭으로는 안 열려 showPicker()로 연다. */}
      <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 flex items-center justify-center text-muted-foreground" style={{ width: PICKER_BUTTON_WIDTH }}>
        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="9" strokeWidth={2} />
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 7v5l3 2" />
        </svg>
      </span>
      <input
        type="time"
        tabIndex={-1}
        aria-label="시계에서 시각 고르기"
        title="시계에서 고르기"
        disabled={disabled}
        value={pickerValue}
        className="absolute inset-y-0 right-0 cursor-pointer opacity-0 disabled:cursor-not-allowed"
        style={{ width: PICKER_BUTTON_WIDTH }}
        onClick={(event) => {
          try {
            event.currentTarget.showPicker?.();
          } catch {
            // 이미 열려 있거나 지원하지 않는 브라우저 — 기본 동작에 맡긴다
          }
        }}
        onChange={(event) => {
          const picked = event.target.value;
          if (!picked) return;
          setDraft(picked);
          onChange(picked);
        }}
      />
    </div>
  );
}
