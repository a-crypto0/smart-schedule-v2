/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    // 배럴 임포트를 파일 단위 임포트로 변환해 컴파일·번들 크기를 줄인다.
    // date-fns는 Next 기본 목록에 있지만 명시해 두고, firebase 모듈러 SDK 진입점을 추가.
    optimizePackageImports: ["date-fns", "firebase/firestore", "firebase/auth", "firebase/app"],
  },
};
module.exports = nextConfig;
