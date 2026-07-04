"use client";
// 라우트 세그먼트 렌더 예외를 잡는 복구 화면. 이 파일이 없으면 렌더 예외 1건이
// 페이지 전체 백스크린으로 이어지고 사용자가 할 수 있는 일이 없다.
import { useEffect } from "react";

export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("route-error:", error);
  }, [error]);

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6">
      <div className="max-w-md w-full text-center space-y-4">
        <div className="mx-auto w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center">
          <svg className="w-6 h-6 text-destructive" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
        </div>
        <h2 className="text-lg font-semibold">화면을 표시하는 중 문제가 발생했습니다</h2>
        <p className="text-sm text-muted-foreground">
          일시적인 오류일 수 있습니다. 다시 시도해도 반복되면 관리자에게 문의해 주세요.
          {error.digest ? ` (오류 코드: ${error.digest})` : null}
        </p>
        <div className="flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={reset}
            className="h-11 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-medium"
          >
            다시 시도
          </button>
          <button
            type="button"
            onClick={() => window.location.assign("/dashboard")}
            className="h-11 px-4 rounded-lg border border-border text-sm font-medium"
          >
            대시보드로 이동
          </button>
        </div>
      </div>
    </div>
  );
}
