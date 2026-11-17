// src/features/settings/components/SearchField.tsx
// 관리 화면의 이름 검색 칸 — 왼쪽 돋보기, 검색어가 있으면 오른쪽 '검색어 지우기'(×).
// 계정·대상자 목록, 담당자 선택기, 계정 수정 창의 대상자 검색이 같은 칸을 복사해 두던 것(A6-074). settings 슬라이스 안에서만 쓴다.
"use client";
import type { KeyboardEvent } from "react";

export function SearchField({
  value,
  onChange,
  placeholder,
  label,
  className = "relative",
  clearable = true,
  onKeyDown,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** 접근성 이름 — 안내 문구(placeholder)를 바꿔도 테스트·스크린리더가 찾는 이름은 그대로 둔다. */
  label: string;
  /** 바깥 틀 클래스(`relative` 포함) — 줄 안에서 늘어날 때 `flex-1 min-w-[180px]` 등 */
  className?: string;
  /** false면 지우기 단추를 두지 않는다(계정 수정 창의 대상자 검색). */
  clearable?: boolean;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
}) {
  return (
    <div className={className}>
      <svg
        className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"
        fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden
      >
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M11 18a7 7 0 100-14 7 7 0 000 14z" />
      </svg>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        aria-label={label}
        className={`settings-input w-full has-leading-icon ${clearable ? "has-trailing-icon" : ""}`}
      />
      {clearable && value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="검색어 지우기"
          className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      )}
    </div>
  );
}
