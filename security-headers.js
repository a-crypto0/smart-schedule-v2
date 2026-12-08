/* eslint-env node */
// security-headers.js
/*
 * 모든 화면·API 응답에 붙이는 보안 헤더(종합분석 B5-018 · A0-008).
 * `next.config.js`의 headers()가 `/:path*`에 붙이고, `npm run smoke:http`가 실제 응답에서 확인한다.
 *
 * - 다른 사이트가 이 앱을 틀(iframe)에 넣지 못하게 한다(클릭재킹) — X-Frame-Options: DENY.
 *   이 앱은 자기 화면을 틀에 넣지 않는다(인쇄는 새 창, Firebase 로그인 틀은 firebaseapp.com 쪽 문서다).
 * - CSP는 **보고 전용**(Content-Security-Policy-Report-Only)이다 — 막지 않고 위반만 브라우저 콘솔에 남긴다.
 *   아래 목록은 앱이 실제로 불러오는 것이다. 강제로 바꾸려면 Next 인라인 스크립트에 nonce를 붙여야 한다(미들웨어 — 후속).
 * - Referrer-Policy는 브라우저 기본값과 같은 strict-origin-when-cross-origin이다. 더 좁히면(no-referrer 등)
 *   Firebase API 키를 '웹사이트 제한'으로 묶은 배포에서 로그인 요청에 출처가 안 실려 로그인이 막힌다.
 */

/** HSTS 기간 — 2년(Vercel 기본값과 같다, 1년 이상). preload는 넣지 않는다(목록 등재는 되돌리기 어렵다). */
const HSTS_MAX_AGE_SECONDS = 63_072_000;

/** Firebase 웹 SDK가 부르는 주소 — Auth(로그인·토큰 갱신)와 Firestore(실시간 구독). */
const FIREBASE_CONNECT_ORIGINS = [
  "https://identitytoolkit.googleapis.com",
  "https://securetoken.googleapis.com",
  "https://firestore.googleapis.com",
];

/**
 * Firebase Auth가 휴대폰·Safari에서 미리 띄우는 로그인 틀의 로더(gapi).
 * 틀 자체는 `https://{authDomain}/__/auth/iframe`이라 frame-src에 authDomain을 둔다.
 */
const FIREBASE_AUTH_SCRIPT_ORIGIN = "https://apis.google.com";

/** 이 앱이 쓰지 않는 기기 기능은 끈다. 임시 비밀번호 복사(클립보드 쓰기)는 쓰므로 끄지 않는다. */
const DENIED_PERMISSIONS = [
  "camera",
  "microphone",
  "geolocation",
  "payment",
  "usb",
  "serial",
  "hid",
  "midi",
  "magnetometer",
  "gyroscope",
  "accelerometer",
  "display-capture",
];

const HOST_PATTERN = /^[A-Za-z0-9.-]+(?::\d{1,5})?$/;

/** 헤더에 넣을 호스트만 남긴다 — 공백·세미콜론이 든 값이 정책을 바꾸지 못하게. */
function safeHost(value) {
  return typeof value === "string" && HOST_PATTERN.test(value) ? value : null;
}

function emulatorOrigins(env) {
  if (env.NEXT_PUBLIC_USE_FIREBASE_EMULATOR !== "1") return [];
  // lib/firebase.ts · lib/firestore.ts와 같은 기본값
  return [
    safeHost(env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099"),
    safeHost(env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8085"),
  ].filter(Boolean).map((host) => `http://${host}`);
}

/**
 * 보고 전용 CSP 문자열.
 * @param {{ dev?: boolean, env?: Record<string, string | undefined> }} [options]
 *   dev — `next dev`(React 새로 고침이 eval을 쓴다). env — 빌드 때의 NEXT_PUBLIC_* 값.
 */
function buildContentSecurityPolicy({ dev = false, env = process.env } = {}) {
  const emulators = emulatorOrigins(env);
  const authDomain = safeHost(env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN);
  const frameOrigins = [authDomain ? `https://${authDomain}` : null, ...emulators].filter(Boolean);
  const directives = [
    ["default-src", "'self'"],
    // 'unsafe-inline' — 루트 레이아웃의 부트 스크립트 둘(글자 크기 · SessionHintBoot)과 Next가 페이지마다 넣는 인라인 스크립트.
    // 해시·nonce를 함께 넣으면 'unsafe-inline'이 꺼져 Next 인라인 스크립트가 걸리므로 넣지 않는다.
    ["script-src", "'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : []), FIREBASE_AUTH_SCRIPT_ORIGIN],
    // 'unsafe-inline' — style 속성과 알림(react-hot-toast)이 넣는 <style>
    ["style-src", "'self'", "'unsafe-inline'"],
    ["img-src", "'self'", "data:", "blob:"],
    ["font-src", "'self'", "data:"],
    ["connect-src", "'self'", ...FIREBASE_CONNECT_ORIGINS, ...emulators],
    ["frame-src", ...(frameOrigins.length > 0 ? frameOrigins : ["'none'"])],
    ["object-src", "'none'"],
    ["base-uri", "'self'"],
    ["form-action", "'self'"],
    ["frame-ancestors", "'none'"],
  ];
  return directives.map((parts) => parts.join(" ")).join("; ");
}

/**
 * next.config.js headers()에 넣는 목록.
 * @param {{ dev?: boolean, env?: Record<string, string | undefined> }} [options]
 * @returns {Array<{ key: string, value: string }>}
 */
function buildSecurityHeaders(options = {}) {
  return [
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Content-Security-Policy-Report-Only", value: buildContentSecurityPolicy(options) },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Strict-Transport-Security", value: `max-age=${HSTS_MAX_AGE_SECONDS}; includeSubDomains` },
    { key: "Permissions-Policy", value: DENIED_PERMISSIONS.map((feature) => `${feature}=()`).join(", ") },
  ];
}

function directiveOf(policy, name) {
  const found = policy.split(";").map((part) => part.trim()).find((part) => part.split(/\s+/)[0] === name);
  return found ? found.split(/\s+/).slice(1) : null;
}

/**
 * 받은 응답 헤더(이름은 소문자 — node:http 형태)에서 빠졌거나 약한 보안 헤더를 찾는다. smoke:http가 쓴다.
 * 설정을 그대로 되비추지 않고 지켜야 할 값을 직접 본다.
 * @param {Record<string, string | string[] | undefined>} headers
 * @returns {string[]} 문제 목록(비면 통과)
 */
function findSecurityHeaderProblems(headers) {
  const get = (name) => {
    const value = headers[name];
    return Array.isArray(value) ? value.join(", ") : value;
  };
  const problems = [];
  if ((get("x-frame-options") ?? "").toUpperCase() !== "DENY") problems.push("x-frame-options가 DENY가 아니다");
  if ((get("x-content-type-options") ?? "").toLowerCase() !== "nosniff") problems.push("x-content-type-options가 nosniff가 아니다");
  const referrer = (get("referrer-policy") ?? "").toLowerCase();
  if (!["strict-origin-when-cross-origin", "strict-origin", "same-origin", "no-referrer"].includes(referrer)) {
    problems.push(`referrer-policy가 약하다: ${referrer || "(없음)"}`);
  }
  const hsts = get("strict-transport-security") ?? "";
  const maxAge = Number(/max-age=(\d+)/i.exec(hsts)?.[1] ?? 0);
  if (maxAge < 31_536_000 || !/includesubdomains/i.test(hsts)) problems.push(`strict-transport-security가 1년·includeSubDomains가 아니다: ${hsts || "(없음)"}`);
  const permissions = get("permissions-policy") ?? "";
  for (const feature of ["camera", "microphone", "geolocation"]) {
    if (!new RegExp(`(^|,\\s*)${feature}=\\(\\)`).test(permissions)) problems.push(`permissions-policy가 ${feature}를 끄지 않는다`);
  }
  const reportOnly = get("content-security-policy-report-only") ?? "";
  if (directiveOf(reportOnly, "frame-ancestors")?.join(" ") !== "'none'") problems.push("보고 전용 CSP에 frame-ancestors 'none'이 없다");
  if (directiveOf(reportOnly, "object-src")?.join(" ") !== "'none'") problems.push("보고 전용 CSP에 object-src 'none'이 없다");
  if (get("x-powered-by")) problems.push("x-powered-by가 남아 있다");
  return problems;
}

module.exports = {
  HSTS_MAX_AGE_SECONDS,
  buildContentSecurityPolicy,
  buildSecurityHeaders,
  findSecurityHeaderProblems,
};
