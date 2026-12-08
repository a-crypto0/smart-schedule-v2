// src/components/ui/ChipListInput.tsx
// 문자열 여러 개를 칩으로 고르는 입력 — 칩 목록 + 입력 칸(Enter·'추가') + 제안 목록(datalist).
// 관리자 '계정 수정' 창과 홈 '담당 지원인력' 편집 창의 소속(제공기관) 입력이 같은 코드를 복사해 두던 것(B2-011).
// 앞뒤 공백을 떼고, 빈 값·이미 있는 값은 더하지 않는다. 빈 값이면 입력도 그대로 둔다.
"use client";
import { useId, useState } from "react";
import { Button } from "@/components/ui/Button";

export function ChipListInput({
  label,
  values,
  onChange,
  suggestions = [],
  placeholder,
  inputLabel,
  inputClassName,
}: {
  /** 칩 목록 위 작은 제목 */
  label: string;
  values: string[];
  onChange: (next: string[]) => void;
  suggestions?: string[];
  placeholder: string;
  /** 입력 칸의 접근성 이름 */
  inputLabel: string;
  /** 화면별 입력 스타일(`form-input` · `settings-input`) */
  inputClassName: string;
}) {
  const [draft, setDraft] = useState("");
  const listId = useId();

  const add = () => {
    const value = draft.trim();
    if (!value) return;
    if (!values.includes(value)) onChange([...values, value]);
    setDraft("");
  };
  const remove = (value: string) => onChange(values.filter((v) => v !== value));

  return (
    <div>
      <p className="text-xs font-medium text-muted-foreground mb-1.5">{label}</p>
      {values.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-2">
          {values.map((value) => (
            <span
              key={value}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium bg-secondary text-foreground border border-border"
            >
              {value}
              <button
                type="button"
                onClick={() => remove(value)}
                aria-label={`${value} 삭제`}
                className="text-muted-foreground hover:text-red-600 leading-none"
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          list={listId}
          placeholder={placeholder}
          aria-label={inputLabel}
          className={`${inputClassName} w-full`}
        />
        <Button type="button" size="sm" variant="secondary" onClick={add}>
          추가
        </Button>
      </div>
      <datalist id={listId}>
        {suggestions.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </div>
  );
}
