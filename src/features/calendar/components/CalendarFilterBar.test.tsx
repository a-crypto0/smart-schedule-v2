// @vitest-environment jsdom
// src/features/calendar/components/CalendarFilterBar.test.tsx
// 팀은 상시 노출 칩 줄에서 이 필터 패널로 들어왔다. 옮기면서 지켜야 할 것은 하나다 —
// 팀이 **4번째 필터 축이 되지 않는 것**. 팀 체크는 저장되지 않고 대상자 선택에서 파생되며,
// 팀을 고르면 대상자 선택 자체가 바뀐다. 그래야 인쇄·CSV·이달 삭제·시나리오 복제·
// 지난달 복사가 지금처럼 대상자 목록 하나만 보고도 화면과 같은 결과를 낸다.
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CalendarFilterBar } from "@/features/calendar/components/CalendarFilterBar";

const teams = [
  { name: "1팀", clientIds: ["c1", "c3"] },
  { name: "2팀", clientIds: ["c2"] },
];
const clients = [
  { id: "c1", name: "김덕연" },
  { id: "c2", name: "이영호" },
  { id: "c3", name: "박서준" },
];

function renderBar(selectedClientIds: string[] = []) {
  const onClientChange = vi.fn();
  render(
    <CalendarFilterBar
      clients={clients}
      teams={teams}
      workers={[]}
      selectedClientIds={selectedClientIds}
      selectedWorkerIds={[]}
      selectedServices={[]}
      layers={{ schedule: true, todo: true, coach: false }}
      clientFilterOpenSignal={0}
      mobileOpen
      onMobileOpenChange={vi.fn()}
      clientSelectAllIds={["c1", "c2", "c3"]}
      clientSelectAllLabel="전체 대상자 선택"
      isWorkerOnly={false}
      canFilterWorkers
      showLegend={false}
      colorBy="service"
      onClientChange={onClientChange}
      onWorkerChange={vi.fn()}
      onServiceChange={vi.fn()}
      setLayers={vi.fn()}
      onToggleLegend={vi.fn()}
      onToggleColorBy={vi.fn()}
      onOpenHelp={vi.fn()}
    />,
  );
  return { onClientChange };
}

// 트리거 버튼의 이름은 선택 상태에 따라 "팀 전체" · "1팀 (2)" · "팀 2"로 바뀐다
// (MultiSelectFilter의 buttonLabel). 셋 다 "팀"을 담고 있고, 이 테스트의 대상자·지원인력·
// 바우처 트리거는 담지 않는다.
const openTeamDropdown = () => fireEvent.click(screen.getByRole("button", { name: /팀/ }));

describe("CalendarFilterBar — 팀 선택기", () => {
  it("팀을 고르면 그 팀 대상자로 대상자 선택을 채운다", () => {
    const { onClientChange } = renderBar();
    openTeamDropdown();
    fireEvent.click(screen.getByRole("checkbox", { name: "1팀 (2)" }));
    expect(onClientChange).toHaveBeenCalledWith(["c1", "c3"]);
  });

  it("이미 고른 팀을 풀면 그 팀 대상자가 빠진다", () => {
    const { onClientChange } = renderBar(["c1", "c2", "c3"]);
    openTeamDropdown();
    fireEvent.click(screen.getByRole("checkbox", { name: "1팀 (2)" }));
    expect(onClientChange).toHaveBeenCalledWith(["c2"]);
  });

  it("팀 대상자가 전부 선택돼 있을 때만 체크로 보인다", () => {
    renderBar(["c1", "c3"]);
    openTeamDropdown();
    expect(screen.getByRole("checkbox", { name: "1팀 (2)" })).toHaveProperty("checked", true);
    expect(screen.getByRole("checkbox", { name: "2팀 (1)" })).toHaveProperty("checked", false);
  });

  it("대상자를 개별로 고르면(팀의 일부) 팀 체크가 풀린다", () => {
    renderBar(["c1"]);
    openTeamDropdown();
    expect(screen.getByRole("checkbox", { name: "1팀 (2)" })).toHaveProperty("checked", false);
  });

  it("팀이 없으면 팀 필터를 아예 그리지 않는다", () => {
    const onClientChange = vi.fn();
    render(
      <CalendarFilterBar
        clients={clients}
        teams={[]}
        workers={[]}
        selectedClientIds={[]}
        selectedWorkerIds={[]}
        selectedServices={[]}
        layers={{ schedule: true, todo: true, coach: false }}
        clientFilterOpenSignal={0}
        mobileOpen
        onMobileOpenChange={vi.fn()}
        clientSelectAllIds={[]}
        clientSelectAllLabel="전체 대상자 선택"
        isWorkerOnly={false}
        canFilterWorkers
        showLegend={false}
        colorBy="service"
        onClientChange={onClientChange}
        onWorkerChange={vi.fn()}
        onServiceChange={vi.fn()}
        setLayers={vi.fn()}
        onToggleLegend={vi.fn()}
        onToggleColorBy={vi.fn()}
        onOpenHelp={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: /팀/ })).toBeNull();
  });
});
