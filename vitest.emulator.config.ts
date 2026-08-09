import { defineConfig } from "vitest/config";
import path from "node:path";

// Firestore 에뮬레이터가 필요한 테스트 전용 설정.
// `firebase emulators:exec`가 띄운 에뮬레이터 안에서만 의미가 있어 기본 `npm test`와 분리한다.
// 실행: npm run test:rules · npm run test:integration
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/firestore/**/*.test.ts", "tests/integration/**/*.test.ts"],
    // 에뮬레이터 왕복이 있어 기본 5초로는 부족하다.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
