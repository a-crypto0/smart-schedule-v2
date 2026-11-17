// @vitest-environment jsdom
// src/features/calendar/components/CalendarPanelBackdrops.test.tsx
// 달력 옆 드로어(일괄 작업·시나리오·현황)는 뒤에 어둡게 깐 단추(PanelBackdrop)를 눌러 닫는다.
// 단추 이름은 스크린리더가 읽는 이름이고, 누르면 그 드로어만 닫힌다. 인쇄에는 나오지 않는다.
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";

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

function bulkProps(overrides: Partial<ComponentProps<typeof CalendarBulkPanels>>): ComponentProps<typeof CalendarBulkPanels> {
  return {
    userUid: "admin-1", user: null, validationScope: null, canWrite: true, canWriteSelectedClient: true,
    year: 2026, month: 11, drawers: CLOSED, onCloseDrawer: vi.fn(), bulkMode: null, selectedDates: [],
    bulkEditTargets: [], importClients: [], clients: [], workers: [], holidaySet: new Set(), holidays: [],
    selectedClientIds: [], selectedWorkerIds: [], selectedServices: [], schedules: [], historicalSchedules: [],
    historicalLoadFailed: false, historicalLoading: false, onOpenAutoRoster: vi.fn(), patterns: [], onCloseBulk: vi.fn(),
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
    render(<CalendarBulkPanels {...bulkProps({ bulkMode: "create", onCloseBulk })} />);
    fireEvent.click(expectBackdrop("일괄 작업 패널 닫기"));
    expect(onCloseBulk).toHaveBeenCalledTimes(1);
  });
});

describe("시나리오 드로어 배경", () => {
  function renderScenario(overrides: Partial<ComponentProps<typeof CalendarScenarioPanels>>) {
    const props: ComponentProps<typeof CalendarScenarioPanels> = {
      year: 2026, month: 11, monthPrefix: "2026-11", scenarioActive: true,
      showScenarioPanel: false, showComparePanel: false, showApplyModal: false,
      scenarios: [], activeId: null, activeName: "", sourceCount: 0, canCreate: true, clients: [],
      original: [], snapshot: [], addedCount: 0, removedCount: 0, keptCount: 0, scopeLabel: "",
      applying: false, promoteBlockedReason: null, deletionReview: { status: "none" } as never,
      onCreate: vi.fn(), onOpen: vi.fn(), onExit: vi.fn(), onRename: vi.fn(), onRemove: vi.fn(),
      onCloseScenarioPanel: vi.fn(), onCloseComparePanel: vi.fn(), onCloseApplyModal: vi.fn(), onPromote: vi.fn(),
      ...overrides,
    };
    render(<CalendarScenarioPanels {...props} />);
    return props;
  }

  it("관리 드로어는 '시나리오 패널 닫기' 배경으로 닫는다", () => {
    const props = renderScenario({ showScenarioPanel: true });
    fireEvent.click(expectBackdrop("시나리오 패널 닫기"));
    expect(props.onCloseScenarioPanel).toHaveBeenCalledTimes(1);
  });

  it("비교 드로어는 '비교 패널 닫기' 배경으로 닫는다", () => {
    const props = renderScenario({ showComparePanel: true });
    fireEvent.click(expectBackdrop("비교 패널 닫기"));
    expect(props.onCloseComparePanel).toHaveBeenCalledTimes(1);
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
