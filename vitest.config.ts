import { defineConfig } from "vitest/config";
import path from "node:path";

// 에뮬레이터 없이 도는 테스트만 담는다. `tests/firestore`·`tests/integration`은 Firestore
// 에뮬레이터가 있어야 하므로 vitest.emulator.config.ts로 분리했다.
//
// 이전에는 include가 `tests/**`까지 포함해 놓고 스크립트는 `vitest run src`로 필터해,
// 설정만 보면 도는 것처럼 보이는 규칙·통합 테스트가 실제로는 한 번도 실행되지 않았다.
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
