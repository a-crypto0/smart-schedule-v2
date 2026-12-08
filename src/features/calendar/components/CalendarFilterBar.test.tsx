// src/features/calendar/components/CalendarFilterBar.test.tsx
// @vitest-environment jsdom
// 팀은 상시 노출 칩 줄 → 별도 "팀" 필터 → 대상자 필터 안의 "팀으로 한 번에" 단추로 옮겨 왔다.
// 옮기면서 지켜야 할 것은 하나다 —
// 팀이 **4번째 필터 축이 되지 않는 것**. 팀 체크는 저장되지 않고 대상자 선택에서 파생되며,
// 팀을 고르면 대상자 선택 자체가 바뀐다. 그래야 인쇄·CSV·이달 삭제·시나리오 복제·
// 지난달 복사가 지금처럼 대상자 목록 하나만 보고도 화면과 같은 결과를 낸다.
import { fireEvent, render, screen, within } from "@testing-library/react";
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

function renderBar(selectedClientIds: string[] = [], layerAccess = { showTodoLayer: true, showCoachLayer: true }) {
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
      showTodoLayer={layerAccess.showTodoLayer}
      showCoachLayer={layerAccess.showCoachLayer}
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

// 대상자 필터를 열면 목록 위에 팀 단추가 있다. 트리거 이름은 선택 상태에 따라 "대상자 전체"·
// "김덕연"·"대상자 2"로 바뀐다(MultiSelectFilter의 buttonLabel).
const openClientDropdown = (name: RegExp | string = /^대상자/) => fireEvent.click(screen.getByRole("button", { name }));
const teamButton = (name: string) => screen.getByRole("button", { name });

describe("CalendarFilterBar — 팀 선택기", () => {
  it("팀을 고르면 그 팀 대상자로 대상자 선택을 채운다", () => {
    const { onClientChange } = renderBar();
    openClientDropdown();
    fireEvent.click(teamButton("1팀 (2)"));
    expect(onClientChange).toHaveBeenCalledWith(["c1", "c3"]);
  });

  it("이미 고른 팀을 풀면 그 팀 대상자가 빠진다", () => {
    const { onClientChange } = renderBar(["c1", "c2", "c3"]);
    openClientDropdown();
    fireEvent.click(teamButton("1팀 (2)"));
    expect(onClientChange).toHaveBeenCalledWith(["c2"]);
  });

  it("팀 대상자가 전부 선택돼 있을 때만 눌린 것으로 보인다", () => {
    renderBar(["c1", "c3"]);
    openClientDropdown();
    expect(teamButton("1팀 (2)").getAttribute("aria-pressed")).toBe("true");
    expect(teamButton("2팀 (1)").getAttribute("aria-pressed")).toBe("false");
  });

  it("대상자를 개별로 고르면(팀의 일부) 팀 단추가 풀린다", () => {
    renderBar(["c1"]);
    openClientDropdown("김덕연");
    expect(teamButton("1팀 (2)").getAttribute("aria-pressed")).toBe("false");
  });

  it("팀 단추는 체크박스가 아니다 — 대상자 체크 개수에 섞이지 않는다", () => {
    renderBar(["c1", "c3"]);
    openClientDropdown();
    expect(screen.getAllByRole("checkbox").filter((box) => (box as HTMLInputElement).checked)).toHaveLength(2);
  });

  it("팀이 없으면 팀 단추를 아예 그리지 않는다", () => {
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
        showTodoLayer
        showCoachLayer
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
    openClientDropdown();
    expect(screen.queryByText("팀으로 한 번에")).toBeNull();
  });
});

describe("CalendarFilterBar — 읽을 수 있는 레이어만(E63)", () => {
  const layers = () => {
    const group = within(screen.getByRole("group", { name: "표시" }));
    return ["근무", "할 일", "주거코치"].filter((name) => group.queryByRole("button", { name }) !== null);
  };

  it("센터 화면은 근무·할 일·주거코치를 모두 보인다", () => {
    renderBar();
    expect(layers()).toEqual(["근무", "할 일", "주거코치"]);
  });

  it("지원인력 전용에게는 주거코치 토글이 없다 — 켜도 아무것도 나오지 않는다", () => {
    renderBar([], { showTodoLayer: true, showCoachLayer: false });
    expect(layers()).toEqual(["근무", "할 일"]);
  });

  it("주거코치 전용에게는 할 일 토글이 없다", () => {
    renderBar([], { showTodoLayer: false, showCoachLayer: true });
    expect(layers()).toEqual(["근무", "주거코치"]);
  });
});
