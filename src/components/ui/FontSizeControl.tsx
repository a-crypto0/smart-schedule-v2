// src/components/ui/FontSizeControl.tsx
// 화면 글자 크기 3단계 세그먼트 — 고령 사용자용 (카카오톡 글자 크기 설정 패턴).
// 값은 html[data-font-scale] + localStorage("fontScale")로 영속된다.
"use client";
import { useEffect, useState } from "react";
import {
  FONT_SCALES,
  FONT_SCALE_STORAGE_KEY,
  fontScaleDatasetValue,
  normalizeFontScale,
  type FontScaleKey,
} from "@/utils/fontScale";

const SAMPLE_SIZE: Record<FontScaleKey, string> = {
  normal: "text-base",
  large: "text-lg",
  xlarge: "text-xl",
};

/**
 * vertical: 폭이 좁은 곳(접힌 사이드바 등)에서 3단계를 세로로 쌓는다.
 * compact: 이름 없이 크기가 다른 "가"만 보인다(이름은 접근성 이름·툴팁으로) — 메뉴가 긴 사이드바에서 높이를 아낀다.
 */
export function FontSizeControl({ vertical = false, compact = false }: { vertical?: boolean; compact?: boolean } = {}) {
  const [scale, setScale] = useState<FontScaleKey>("normal");

  // 부트스트랩 스크립트가 이미 적용한 dataset에서 동기화 (hydration-safe)
  useEffect(() => {
    setScale(normalizeFontScale(document.documentElement.dataset.fontScale));
  }, []);

  const apply = (key: FontScaleKey) => {
    setScale(key);
    const value = fontScaleDatasetValue(key);
    if (value) {
      document.documentElement.dataset.fontScale = value;
    } else {
      delete document.documentElement.dataset.fontScale;
    }
    try { localStorage.setItem(FONT_SCALE_STORAGE_KEY, key); } catch { /* storage 불가 환경 무시 */ }
  };

  return (
    <div className={`flex gap-2 ${vertical ? "flex-col" : ""}`} role="group" aria-label="화면 글자 크기">
      {FONT_SCALES.map(({ key, label }) => (
        <button
          key={key}
          type="button"
          onClick={() => apply(key)}
          aria-pressed={scale === key}
          aria-label={compact ? `글자 ${label}` : undefined}
          title={compact ? label : undefined}
          className={`flex-1 ${compact ? "min-h-9" : "min-h-[44px] py-1.5"} rounded-lg border px-2 flex flex-col items-center justify-center gap-0.5 transition-colors ${
            scale === key
              ? "border-primary bg-primary/10 text-primary"
              : "border-border bg-card text-muted-foreground hover:text-foreground hover:border-primary/40"
          }`}
        >
          <span className={`${SAMPLE_SIZE[key]} font-bold leading-none`} aria-hidden={compact || undefined}>가</span>
          {!compact && <span className="text-xs font-medium">{label}</span>}
        </button>
      ))}
    </div>
  );
}
