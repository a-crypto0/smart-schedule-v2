/* eslint-disable @typescript-eslint/no-require-imports -- Next가 CommonJS로 읽는 설정 */
const { PHASE_DEVELOPMENT_SERVER } = require("next/constants");
const { buildSecurityHeaders } = require("./security-headers");

/** @type {(phase: string) => import('next').NextConfig} */
module.exports = (phase) => ({
  experimental: {
    // 배럴 임포트를 파일 단위 임포트로 변환해 컴파일·번들 크기를 줄인다.
    // date-fns는 Next 기본 목록에 있지만 명시해 두고, firebase 모듈러 SDK 진입점을 추가.
    optimizePackageImports: ["date-fns", "firebase/firestore", "firebase/auth", "firebase/app"],
  },
  // 응답에 Next 버전 표시(X-Powered-By)를 싣지 않는다.
  poweredByHeader: false,
  // 모든 화면·API 응답에 보안 헤더(B5-018) — 값과 이유는 security-headers.js.
  async headers() {
    return [{ source: "/:path*", headers: buildSecurityHeaders({ dev: phase === PHASE_DEVELOPMENT_SERVER, env: process.env }) }];
  },
});
