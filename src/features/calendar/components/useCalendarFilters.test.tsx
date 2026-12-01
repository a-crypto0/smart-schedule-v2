// src/features/calendar/components/useCalendarFilters.test.tsx
// @vitest-environment jsdom
// 빈 달력 CTA·근무 추가 버튼이 모바일에서 대상자 필터를 실제로 열리게 하는지 고정한다.
// clientFilterOpenSignal만 올려서는 안 되고, 접힌 모바일 패널(mobileFilterOpen)도 함께
// 펼쳐져야 한다 — 패널이 접힌 채로 내부 드롭다운만 열려 봐야 화면엔 아무것도 안 보인다.
import { act, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useCalendarFilters } from "@/features/calendar/components/useCalendarFilters";

type Hook = ReturnType<typeof useCalendarFilters>;

function renderFilters(initialClients: string[] = []) {
  const captured = { current: null as Hook | null };
  function Probe() {
    captured.current = useCalendarFilters(initialClients);
    return null;
  }
  render(<Probe />);
  return captured;
}

describe("useCalendarFilters — 모바일 필터 패널 열림", () => {
  it("기본은 접힘이다", () => {
    const hook = renderFilters();
    expect(hook.current!.mobileFilterOpen).toBe(false);
  });

  it("clientFilterOpenSignal이 올라가면 접힌 패널도 함께 펼쳐진다", () => {
    const hook = renderFilters();
    act(() => { hook.current!.setClientFilterOpenSignal((n) => n + 1); });
    expect(hook.current!.mobileFilterOpen).toBe(true);
  });

  it("펼친 뒤 다시 신호가 오면 이미 열려 있어도 그대로 열림을 유지한다", () => {
    const hook = renderFilters();
    act(() => { hook.current!.setClientFilterOpenSignal((n) => n + 1); });
    act(() => { hook.current!.setMobileFilterOpen(false); });
    act(() => { hook.current!.setClientFilterOpenSignal((n) => n + 1); });
    expect(hook.current!.mobileFilterOpen).toBe(true);
  });

  it("수동 토글(필터 ▼/▲)은 신호와 무관하게 독립적으로 동작한다", () => {
    const hook = renderFilters();
    act(() => { hook.current!.setMobileFilterOpen(true); });
    expect(hook.current!.mobileFilterOpen).toBe(true);
    act(() => { hook.current!.setMobileFilterOpen(false); });
    expect(hook.current!.mobileFilterOpen).toBe(false);
  });
});
