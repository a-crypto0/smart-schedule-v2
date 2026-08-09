import { afterEach } from "vitest";

// @testing-library의 자동 cleanup은 `globals: true`일 때만 걸린다. 이 저장소는 describe/it을
// 명시 import하는 스타일이라 자동 cleanup이 없어, 앞선 테스트의 컴포넌트가 마운트된 채 남아
// window 이벤트 리스너가 중복 등록되는 문제가 있었다(Ctrl+Z 한 번에 핸들러 2회 실행).
//
// node 환경 테스트에서는 RTL을 불러올 필요가 없으므로 DOM이 있을 때만 동적으로 import한다.
afterEach(async () => {
  if (typeof document === "undefined") return;
  const { cleanup } = await import("@testing-library/react");
  cleanup();
});
