// src/features/settings/components/SettingsPanelHeader.tsx
"use client";
import type { ReactNode } from "react";

/**
 * 설정 패널 공통 헤더.
 * 모든 관리 화면이 동일한 제목/설명/액션 레이아웃을 쓰도록 표준화한다.
 * - title: 패널 제목
 * - description: 한 줄 설명 또는 건수 요약(ReactNode 허용 — 동적 카운트 표시용)
 * - actions: 우측 영역(주요 버튼, 기간 네비게이션 등)
 */
export function SettingsPanelHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h3 className="text-lg font-semibold text-foreground">{title}</h3>
        {description !== undefined && (
          <p className="text-sm text-muted-foreground mt-0.5">{description}</p>
        )}
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}
