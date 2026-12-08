// src/features/calendar/components/CalendarPanelBackdrops.test.tsx
// @vitest-environment jsdom
// 달력 옆 드로어(일괄 작업·시나리오·현황)는 뒤에 어둡게 깐 단추(PanelBackdrop)를 눌러 닫는다.
// 단추 이름은 스크린리더가 읽는 이름이고, 누르면 그 드로어만 닫힌다. 인쇄에는 나오지 않는다.
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import type { AppUser } from "@/types";

// 드로어 본문은 이 테스트의 관심 밖이다 — 배경 단추만 본다.
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/features/calendar/components/ScenarioPanel", () => ({ ScenarioPanel: () => null }));
vi.mock("@/features/calendar/components/ScenarioComparePanel", () => ({ ScenarioComparePanel: () => null }));
vi.mock("@/features/calendar/components/ScenarioApplyModal", () => ({ ScenarioApplyModal: () => null }));
vi.mock("@/features/calendar/components/SummaryPanel", () => ({ SummaryPanel: () => null }));

import { CalendarBulkPanels } from "@/features/calendar/components/CalendarBulkPanels";
import { CalendarScenarioPanels } from "@/features/calendar/components/CalendarScenarioPanels";
import { CalendarSummaryDock } from "@/features/calendar/components/CalendarSummaryDock";

const CLOSED = { import: false, monthCopy: false, voucherFill: false, autoRoster: false, pattern: false };

const ADMIN = { uid: "admin-1", role: "admin", roles: ["admin"], isActive: true } as AppUser;

function bulkProps(overrides: Partial<ComponentProps<typeof CalendarBulkPanels>>): ComponentProps<typeof CalendarBulkPanels> {
  return {
    user: ADMIN, validationScope: null, canWrite: true, canWriteSelectedClient: true, year: 2026, month: 11,
    data: {
      clients: [], workers: [], holidaySet: new Set(), holidays: [], schedules: [], activePatterns: [],
      historicalSchedules: [], historicalLoadFailed: false, historicalLoading: false,
    },
    importClients: [], filters: { clientIds: [], workerIds: [], services: [] },
    drawers: CLOSED, onCloseDrawer: vi.fn(), onOpenAutoRoster: vi.fn(),
    bulk: { mode: null, selectedDates: [], editTargets: [], onClose: vi.fn() },
    ...overrides,
  };
}

function expectBackdrop(name: string) {
  const backdrop = screen.getByRole("button", { name });
  expect(backdrop.className).toContain("no-print");
  expect(backdrop.className).toContain("fixed inset-0 z-30");
  expect(backdrop.className).toContain("bg-black/20");
  return backdrop;
}

describe("일괄 작업 드로어 배경", () => {
  it.each([
    ["import", "가져오기 패널 닫기"],
    ["monthCopy", "지난달 복사 패널 닫기"],
    ["voucherFill", "바우처 조정 제안 패널 닫기"],
    ["autoRoster", "자동 생성 패널 닫기"],
    ["pattern", "패턴 패널 닫기"],
  ] as const)("%s 드로어는 '%s' 배경으로 그 드로어만 닫는다", (key, name) => {
    const onCloseDrawer = vi.fn();
    render(<CalendarBulkPanels {...bulkProps({ drawers: { ...CLOSED, [key]: true }, onCloseDrawer })} />);
    fireEvent.click(expectBackdrop(name));
    expect(onCloseDrawer).toHaveBeenCalledWith(key);
  });

  it("일괄 작성 창은 '일괄 작업 패널 닫기' 배경으로 닫는다", () => {
    const onCloseBulk = vi.fn();
    render(<CalendarBulkPanels {...bulkProps({ bulk: { mode: "create", selectedDates: [], editTargets: [], onClose: onCloseBulk } })} />);
    fireEvent.click(expectBackdrop("일괄 작업 패널 닫기"));
    expect(onCloseBulk).toHaveBeenCalledTimes(1);
  });
});

describe("시나리오 드로어 배경", () => {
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

  it("관리 드로어는 '시나리오 패널 닫기' 배경으로 닫는다", () => {
    const panels = renderScenario({ showScenarioPanel: true });
    fireEvent.click(expectBackdrop("시나리오 패널 닫기"));
    expect(panels.closeScenarioPanel).toHaveBeenCalledTimes(1);
  });

  it("비교 드로어는 '비교 패널 닫기' 배경으로 닫는다", () => {
    const panels = renderScenario({ showComparePanel: true });
    fireEvent.click(expectBackdrop("비교 패널 닫기"));
    expect(panels.closeComparePanel).toHaveBeenCalledTimes(1);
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
