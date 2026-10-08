// src/components/ui/TimeInput.tsx
// 24시간제 시각 입력 — 브라우저 기본 <input type="time">은 OS 언어에 따라 오전/오후로 표시되고
// 속성으로 끌 방법이 없어, 숫자로 받아 "HH:MM"으로 정규화한다.
"use client";
import { useEffect, useState } from "react";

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

  return (
    <input
      type="text"
      inputMode="numeric"
      autoComplete="off"
      maxLength={5}
      placeholder="예: 09:00"
      {...props}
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
  );
}
