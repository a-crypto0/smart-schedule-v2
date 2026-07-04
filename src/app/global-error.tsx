"use client";
// 루트 레이아웃 자체가 던진 예외를 잡는 최후 방어선. 루트 레이아웃을 대체하므로
// html/body를 직접 렌더해야 하며, 전역 CSS·컨텍스트에 의존하지 않는다.
import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("global-error:", error);
  }, [error]);

  return (
    <html lang="ko">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: 0 }}>
        <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <div style={{ maxWidth: 420, textAlign: "center" }}>
            <h2 style={{ fontSize: 18, marginBottom: 8 }}>앱을 불러오는 중 문제가 발생했습니다</h2>
            <p style={{ fontSize: 14, color: "#666", marginBottom: 16 }}>
              새로고침해도 반복되면 관리자에게 문의해 주세요.
              {error.digest ? ` (오류 코드: ${error.digest})` : null}
            </p>
            <button
              type="button"
              onClick={reset}
              style={{
                height: 44,
                padding: "0 16px",
                borderRadius: 8,
                border: "1px solid #ccc",
                background: "#111",
                color: "#fff",
                fontSize: 14,
                cursor: "pointer",
              }}
            >
              다시 시도
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
