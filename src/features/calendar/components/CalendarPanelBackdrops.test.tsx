// src/features/calendar/components/CalendarPanelBackdrops.test.tsx
// @vitest-environment jsdom
// 달력 옆 드로어 뒤에는 어둡게 깐 단추(PanelBackdrop)가 있고 누르면 그 드로어만 닫힌다. 단추 이름은 스크린리더가 읽는 이름이고 인쇄에는 나오지 않는다.
// 일괄 작업·시나리오 드로어는 서랍 패널(`components/ui/Drawer`)이 바탕까지 그린다 — 여기서는 실제 시나리오 패널을 그려 확인한다.
// 일괄 작업 패널의 닫기 배선은 `UnifiedCalendar.panels.test.tsx`, 바탕·Esc·저장 중 막기는 `Drawer.test.tsx`가 본다. 현황 도킹은 서랍이 아니라 자기 바탕을 둔다.
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";

vi.mock("@/features/calendar/components/ScenarioApplyModal", () => ({ ScenarioApplyModal: () => null }));
vi.mock("@/features/calendar/components/SummaryPanel", () => ({ SummaryPanel: () => null }));

import { CalendarScenarioPanels } from "@/features/calendar/components/CalendarScenarioPanels";
import { CalendarSummaryDock } from "@/features/calendar/components/CalendarSummaryDock";

function expectBackdrop(name: string) {
  const backdrop = screen.getByRole("button", { name });
  expect(backdrop.className).toContain("no-print");
  expect(backdrop.className).toContain("fixed inset-0 z-30");
  expect(backdrop.className).toContain("bg-black/20");
  return backdrop;
}

describe("시나리오 드로어 — 서랍 패널", () => {
  type ScenarioPanelsProps = ComponentProps<typeof CalendarScenarioPanels>;
  function renderScenario(open: Partial<Pick<ScenarioPanelsProps["panels"], "showScenarioPanel" | "showComparePanel">>) {
    const panels: ScenarioPanelsProps["panels"] = {
      showScenarioPanel: false, showComparePanel: false, showApplyModal: false,
      closeScenarioPanel: vi.fn(), closeComparePanel: vi.fn(), closeApplyModal: vi.fn(),
      ...open,
    };
    const props: ScenarioPanelsProps = {
      year: 2026, month: 11, monthPrefix: "2026-11", panels,
      scenario: {
        isActive: true, scenarios: [], activeId: null, activeName: "", workingSnapshot: [],
        renameScenario: vi.fn(), removeScenario: vi.fn(),
      },
      windows: {
        applyingScenario: false, scenarioSourceSchedules: [],
        promoteScope: {
          diff: { added: [], removed: [], keptCount: 0 }, clientIds: new Set(),
          promoteBlockedReason: null, deletionReview: { status: "none" },
        } as never,
        createScenarioWindow: vi.fn(), openSavedScenarioWindow: vi.fn(), handleExitScenario: vi.fn(), handleScenarioPromote: vi.fn(),
      },
      canCreate: true, clients: [], original: [],
    };
    render(<CalendarScenarioPanels {...props} />);
    return panels;
  }

  it("관리 드로어는 이름 있는 dialog이고 '시나리오 패널 닫기' 배경으로 닫는다", () => {
    const panels = renderScenario({ showScenarioPanel: true });
    expect(screen.getByRole("dialog", { name: "시나리오 비교 — 2026년 11월" }).getAttribute("aria-modal")).toBe("true");
    fireEvent.click(expectBackdrop("시나리오 패널 닫기"));
    expect(panels.closeScenarioPanel).toHaveBeenCalledTimes(1);
  });

  it("비교 드로어는 '비교 패널 닫기' 배경과 Esc로 닫는다", () => {
    const panels = renderScenario({ showComparePanel: true });
    const drawer = screen.getByRole("dialog", { name: "원본 ↔ 시나리오 비교 — 2026년 11월" });
    fireEvent.click(expectBackdrop("비교 패널 닫기"));
    fireEvent.keyDown(drawer, { key: "Escape" });
    expect(panels.closeComparePanel).toHaveBeenCalledTimes(2);
  });
});

describe("현황 도킹 배경", () => {
  it("'현황 패널 닫기' 배경은 넓은 화면(xl)에서 감추고, 누르면 닫는다", () => {
    const onClose = vi.fn();
    render(
      <CalendarSummaryDock
        open schedules={[]} clients={[]} year={2026} month={11} historicalSchedules={[]}
        historicalLoadFailed={false} historicalUnavailable={false} historicalLoading={false}
        holidays={[]} workers={[]} onClose={onClose}
      />,
    );
    const backdrop = expectBackdrop("현황 패널 닫기");
    expect(backdrop.className).toContain("xl:hidden");
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
