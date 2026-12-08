// src/features/calendar/components/useInitialScenario.test.tsx
// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useInitialScenario } from "@/features/calendar/components/useInitialScenario";
import type { ScheduleScenario } from "@/types";

describe("새 창 시나리오 자동 진입", () => {
  it("목록 구독이 늦게 도착해도 해당 시나리오를 한 번만 연다", () => {
    const open = vi.fn();
    const scenario = { id: "scenario-1" } as ScheduleScenario;
    function Probe({ rows }: { rows: ScheduleScenario[] }) {
      useInitialScenario("scenario-1", rows, open);
      return null;
    }
    const view = render(<Probe rows={[]} />);
    expect(open).not.toHaveBeenCalled();
    view.rerender(<Probe rows={[scenario]} />);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith("scenario-1");
    view.rerender(<Probe rows={[scenario]} />);
    expect(open).toHaveBeenCalledTimes(1);
  });
});
