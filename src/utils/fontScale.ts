// src/utils/fontScale.ts
// 화면 글자 크기 설정 — html font-size 스케일(rem 기반 Tailwind 클래스에 전역 적용).
// 인쇄는 globals.css print 블록에서 항상 100%로 고정된다.

export const FONT_SCALE_STORAGE_KEY = "fontScale";

export type FontScaleKey = "normal" | "large" | "xlarge";

export interface FontScaleOption {
  key: FontScaleKey;
  label: string;
  pct: number;
}

export const FONT_SCALES: FontScaleOption[] = [
  { key: "normal", label: "보통", pct: 100 },
  { key: "large", label: "크게", pct: 112.5 },
  { key: "xlarge", label: "아주 크게", pct: 125 },
];

/** localStorage 원시값을 유효한 스케일 키로 정규화 (미지/null → normal) */
export function normalizeFontScale(raw: string | null | undefined): FontScaleKey {
  return raw === "large" || raw === "xlarge" ? raw : "normal";
}

/** html dataset에 적용할 값 — normal은 attribute 제거(undefined) */
export function fontScaleDatasetValue(key: FontScaleKey): string | undefined {
  return key === "normal" ? undefined : key;
}
