// src/components/ui/Skeleton.tsx
// 초기 로딩용 자리표시자 — "빈 화면 = 데이터 없음?" 모호함 해소 (갱신류 작업은 기존 스피너 유지)
import { clsx } from "clsx";

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx("animate-pulse rounded-lg bg-muted", className)} aria-hidden="true" />;
}
