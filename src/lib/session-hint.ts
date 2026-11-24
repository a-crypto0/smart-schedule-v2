// src/lib/session-hint.ts
// "이 브라우저에는 로그인 세션이 있을 것 같다"는 표시 — 로그인 상태를 확정하기 전의 첫 그림을 고른다(사용자 결정 2026-11-24).
//
// (main) 화면은 로그인 상태(인증 복원 → 사용자 문서 → 역할)를 모르는 동안 앱 틀 뼈대를 그린다(U07). 그런데 로그아웃한 브라우저가
// /dashboard 같은 주소를 열면 로그인 화면으로 넘어가기 전에 앱 틀이 잠깐 보였다. 그래서 세션이 있을 것 같을 때만 뼈대를,
// 아니면 가운데 준비 표시를 보인다.
//
// 표시는 localStorage 한 칸이다 — 로그인 사용자가 확인되면 `markSessionHint`(lib/auth-context), 로그아웃·끝난 세션·세션 없음이
// 확인되면 `clearSessionHint`. 화면은 이 값을 **React 렌더에서 읽지 않는다**: 루트 레이아웃의 부트 스크립트(`SESSION_HINT_BOOT_SCRIPT`)가
// 첫 페인트 전에 `<html data-session-hint>`를 붙이고, 앱 틀은 두 그림을 모두 그린 채 CSS(`SESSION_HINT_STYLE`)가 하나만 보인다.
// 그래서 서버 HTML과 첫 클라이언트 그림이 같고(하이드레이션 불일치 없음 — `<html>`은 이미 suppressHydrationWarning, 글자 크기 부트
// 스크립트와 같은 틀), 세션이 있는 사람은 첫 페인트부터 뼈대를 본다(그린 뒤 읽으면 준비 표시 → 뼈대로 한 번 더 바뀐다).
// 저장소를 못 쓰면(사생활 보호 모드·차단) 표시가 없으니 가운데 준비 표시다 — 안전한 기본값.
// ⚠️ 표시는 짐작일 뿐이다 — 권한·역할 판단에 쓰지 않는다. 뼈대에는 역할에 기대는 것이 없다(메뉴 항목·이름·본문은 역할 확정 뒤).

export const SESSION_HINT_STORAGE_KEY = "smart-schedule:session-hint";

/** 부트 스크립트가 `<html>`에 붙이는 속성 — CSS가 이것으로 고른다. */
const SESSION_HINT_ATTRIBUTE = "data-session-hint";

/** 앱 틀이 로그인 상태를 모르는 동안 그리는 두 그림에 붙이는 속성(값 `skeleton` | `neutral` — `features/app-shell/AppShell.tsx`). */
const SESSION_PENDING_ATTRIBUTE = "data-session-pending";

/** 첫 페인트 전에 도는 부트 스크립트(루트 레이아웃 `<body>` 맨 앞) — 저장소 접근은 try로 감싼다. */
export const SESSION_HINT_BOOT_SCRIPT =
  `try{if(localStorage.getItem(${JSON.stringify(SESSION_HINT_STORAGE_KEY)})==="1")`
  + `document.documentElement.setAttribute(${JSON.stringify(SESSION_HINT_ATTRIBUTE)},"")}catch(e){}`;

/** 표시가 없으면 뼈대를, 있으면 준비 표시를 감춘다. 선택자 명시도(0,2,1)가 Tailwind 표시 유틸리티(0,1,0)보다 높다. */
export const SESSION_HINT_STYLE =
  `html:not([${SESSION_HINT_ATTRIBUTE}]) [${SESSION_PENDING_ATTRIBUTE}="skeleton"],`
  + `html[${SESSION_HINT_ATTRIBUTE}] [${SESSION_PENDING_ATTRIBUTE}="neutral"]{display:none}`;

/** 로그인 사용자를 확인했다 — 다음 첫 로드에서 뼈대를 그린다. 저장소를 못 쓰면 조용히 넘어간다. */
export function markSessionHint(): void {
  try {
    window.localStorage.setItem(SESSION_HINT_STORAGE_KEY, "1");
  } catch {
    // 저장소를 못 쓰면 표시 없이 — 다음 첫 로드는 가운데 준비 표시다.
  }
}

/**
 * 세션이 없거나 끝났다 — 다음 첫 로드는 가운데 준비 표시. 지금 문서의 `<html>` 속성은 건드리지 않는다: 속성은 첫 로드의 짐작이고,
 * 로그인 상태가 확정된 뒤의 그림은 앱 틀이 상태로 고른다(세션 없음이면 표시와 무관하게 준비 표시 → 로그인 화면).
 */
export function clearSessionHint(): void {
  try {
    window.localStorage.removeItem(SESSION_HINT_STORAGE_KEY);
  } catch {
    // 저장소를 못 쓰면 지울 것도 없다.
  }
}
