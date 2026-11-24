// src/features/app-shell/SessionHintBoot.tsx
// 루트 레이아웃 `<body>` 맨 앞(앱 틀보다 먼저) — 첫 페인트 전에 세션 표시를 `<html data-session-hint>`로 옮기고(부트 스크립트),
// 앱 틀이 로그인 상태를 모르는 동안 그리는 두 그림(뼈대 / 가운데 준비 표시) 중 하나만 보이게 한다(CSS). 표시와 규칙은 lib/session-hint.
// 서버 컴포넌트다 — 렌더 결과가 늘 같아 서버 HTML과 첫 클라이언트 그림이 어긋나지 않는다(사용자 결정 2026-11-24).
import { SESSION_HINT_BOOT_SCRIPT, SESSION_HINT_STYLE } from "@/lib/session-hint";

export function SessionHintBoot() {
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: SESSION_HINT_STYLE }} />
      <script dangerouslySetInnerHTML={{ __html: SESSION_HINT_BOOT_SCRIPT }} />
    </>
  );
}
