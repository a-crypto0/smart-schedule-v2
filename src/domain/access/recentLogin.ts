// src/domain/access/recentLogin.ts
// "방금 로그인했는가" — 비밀번호 변경처럼 세션을 이어받으면 안 되는 동작의 문턱.
//
// 왜 필요한가: 비밀번호 변경 경로는 현재 비밀번호를 묻지 않는다(임시 비밀번호를 받은 사람이
// 처음 바꾸는 화면이라 물을 수 없다). 그러면 열어 둔 채 자리를 비운 탭이나 훔친 ID 토큰으로
// 남이 비밀번호를 바꿔 계정을 가져갈 수 있다. 토큰의 `auth_time`(실제로 비밀번호를 친 시각 —
// 토큰을 갱신해도 바뀌지 않는다)이 최근일 때만 허용해 그 창을 줄인다.
//
// 왜 10분인가: Firebase 클라이언트 SDK가 민감 동작에 쓰는 기준은 5분이다. 이 앱의 주 사용자는
// 고령 지원인력이라 로그인 → 강제 변경 화면 → 새 비밀번호 두 번 입력에 몇 분이 걸릴 수 있어,
// 정상 흐름이 막히지 않도록 두 배를 둔다. ID 토큰 자체는 1시간 유효하므로 10분이어도
// "토큰만 있으면 바꾼다"보다 창이 6분의 1로 준다.

export const RECENT_LOGIN_MAX_AGE_MINUTES = 10;
const RECENT_LOGIN_MAX_AGE_MS = RECENT_LOGIN_MAX_AGE_MINUTES * 60 * 1000;
/** 서버·클라이언트 시계 차이로 미래 시각이 찍힌 토큰을 허용하는 폭(초 단위 반올림 포함). */
const CLOCK_SKEW_MS = 60 * 1000;

/**
 * `auth_time`(초, ID 토큰 클레임)이 지금으로부터 문턱 안인가.
 * 값이 없거나 숫자가 아니면 **최근이 아니다**로 본다 — 확인할 수 없으면 막는 쪽이 안전하다.
 */
export function isRecentLogin(authTimeSeconds: unknown, nowMs: number): boolean {
  if (typeof authTimeSeconds !== "number" || !Number.isFinite(authTimeSeconds)) return false;
  const age = nowMs - authTimeSeconds * 1000;
  return age >= -CLOCK_SKEW_MS && age <= RECENT_LOGIN_MAX_AGE_MS;
}

/** 서버가 `recent-login-required`와 함께 보내는 안내. 화면도 같은 문장을 쓴다. */
export const RECENT_LOGIN_REQUIRED_MESSAGE =
  `보안을 위해 로그인한 지 ${RECENT_LOGIN_MAX_AGE_MINUTES}분이 지나면 비밀번호를 바꿀 수 없습니다. ` +
  "로그아웃한 뒤 다시 로그인해서 바꿔 주세요.";
