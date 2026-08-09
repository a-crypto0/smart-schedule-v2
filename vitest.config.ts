import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

// 에뮬레이터 없이 도는 테스트만 담는다. `tests/firestore`·`tests/integration`은 Firestore
// 에뮬레이터가 있어야 하므로 vitest.emulator.config.ts로 분리했다.
//
// 이전에는 include가 `tests/**`까지 포함해 놓고 스크립트는 `vitest run src`로 필터해,
// 설정만 보면 도는 것처럼 보이는 규칙·통합 테스트가 실제로는 한 번도 실행되지 않았다.
//
// 기본 환경은 node다. 훅·컴포넌트 테스트는 파일 첫 줄에 `// @vitest-environment jsdom`을
// 붙여 그 파일만 DOM 환경으로 돌린다 — 순수 로직 테스트에 DOM 비용을 물리지 않기 위함이다.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: "node",
    setupFiles: ["./vitest.setup.ts"],
    // `tests/scripts`는 `scripts/*.js`(배포 점검·역할 smoke) 순수 로직 테스트다.
    // 앱 소스가 아니라 src 밖에 두되, 에뮬레이터가 필요 없으므로 여기서 함께 돈다.
    include: ["src/**/*.test.{ts,tsx}", "tests/scripts/**/*.test.{ts,tsx}"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
