// @vitest-environment jsdom
// src/features/calendar/components/useScenarioActions.test.tsx
// 시나리오 반영은 지금 보는 달의 실제 근무와 비교한다. 열린 시나리오가 다른 달 것이면
// 그 달 근무 전부가 삭제 후보가 되므로(확인 체크 한 번이면 통과) 반영 자체를 막는다.
import { act, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Schedule, ScenarioSchedule, ScheduleScenario } from "@/types";

const mocks = vi.hoisted(() => ({
  saveSchedulesBatch: vi.fn(async (_items: unknown[]) => {}),
  deleteSchedulesBatch: vi.fn(async (_ids: string[]) => {}),
  toastError: vi.fn(),
}));

vi.mock("@/services/schedule.service", () => ({
  saveSchedulesBatch: mocks.saveSchedulesBatch,
  deleteSchedulesBatch: mocks.deleteSchedulesBatch,
}));
vi.mock("@/services/schedule-queries.service", () => ({ fetchSchedulesByDateRangeForUser: vi.fn(async () => []) }));
vi.mock("react-hot-toast", () => ({
  default: Object.assign(vi.fn(), { success: vi.fn(), error: mocks.toastError }),
}));

import { useScenarioActions } from "@/features/calendar/components/useScenarioActions";

type Actions = ReturnType<typeof useScenarioActions>;
type ScenarioEditor = Parameters<typeof useScenarioActions>[0]["scenario"];

const ADMIN = { uid: "admin-1", name: "관리자", role: "admin", roles: ["admin"], isActive: true } as unknown as AppUser;

function row(id: string, date: string): Schedule {
  return {
    id, date, clientId: "c1", clientName: "대상자", service: "활동지원", workerId: "w1", workerName: "인력",
    startTime: "09:00", endTime: "12:00", hours: 3, note: "",
    createdBy: "", updatedBy: "", createdAt: "2026-08-01T00:00:00.000Z", updatedAt: "2026-08-01T00:00:00.000Z",
  };
}

// 8월 시나리오: 8월 실제 근무 1건을 복제해 시간만 바꿨다.
const AUGUST_SNAPSHOT = [{ ...row("snap-1", "2026-08-03"), startTime: "13:00", endTime: "16:00" }] as ScenarioSchedule[];
const AUGUST_SCENARIO = {
  id: "scenario-1", name: "8월안", year: 2026, month: 8, snapshot: AUGUST_SNAPSHOT,
  scopeClientIds: ["c1"], baseline: [{ id: "live-aug", clientId: "c1", updatedAt: "2026-08-01T00:00:00.000Z" }],
  ownerId: "admin-1", createdBy: "admin-1", updatedBy: "admin-1", createdAt: "", updatedAt: "",
} as ScheduleScenario;

function editor(activeYear: number, activeMonth: number): ScenarioEditor {
  return {
    scenarios: [{ ...AUGUST_SCENARIO, year: activeYear, month: activeMonth }],
    isActive: true,
    activeId: "scenario-1",
    activeName: "8월안",
    activeYear,
    activeMonth,
    workingSnapshot: AUGUST_SNAPSHOT,
    exitScenario: vi.fn(async () => {}),
    createScenario: vi.fn(async () => null),
  } as unknown as ScenarioEditor;
}

function renderActions(scenario: ScenarioEditor, monthPrefix: string, schedules: Schedule[]) {
  const captured = { current: null as Actions | null };
  const noop = () => {};
  const selected = ["c1"];
  function Probe() {
    captured.current = useScenarioActions({
      scenario, user: ADMIN, clients: [], schedules, schedulesLoaded: true, monthPrefix,
      selectedClientIds: selected, closeComparePanel: noop, closeApplyModal: noop, closeScenarioPanel: noop,
    });
    return null;
  }
  render(<Probe />);
  return captured;
}

beforeEach(() => {
  mocks.saveSchedulesBatch.mockClear();
  mocks.deleteSchedulesBatch.mockClear();
  mocks.toastError.mockClear();
});

describe("useScenarioActions — 시나리오의 달과 보는 달", () => {
  it("다른 달의 시나리오는 삭제 확인을 체크해도 반영하지 않는다", async () => {
    // 화면은 9월, 열린 시나리오는 8월 것이다. 9월 실제 근무는 시나리오에 없으니 전부 삭제 후보다.
    const september = [row("live-sep-1", "2026-09-01"), row("live-sep-2", "2026-09-02")];
    const captured = renderActions(editor(2026, 8), "2026-09-", september);

    await act(async () => { captured.current!.promoteScope.deletionReview.setConfirmed(true); });
    expect(captured.current!.promoteScope.promoteBlockedReason).toContain("2026년 8월");

    await act(async () => { await captured.current!.handleScenarioPromote(); });

    expect(mocks.deleteSchedulesBatch).not.toHaveBeenCalled();
    expect(mocks.saveSchedulesBatch).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalledWith(expect.stringContaining("2026년 8월"));
  });

  it("이미 다른 달로 옮겨진 시나리오(달은 9월·스냅샷은 8월)는 삭제 확인을 체크해도 반영하지 않는다", async () => {
    // 수정 전 버그로 옮겨진 문서: year·month는 9월이라 9월 목록에서 열리지만 스냅샷·baseline은 8월 것이다.
    // 9월 실제 근무는 baseline에 없어 전부 "추가된 근무"로 삭제 후보가 된다.
    const september = [row("live-sep-1", "2026-09-01"), row("live-sep-2", "2026-09-02")];
    const captured = renderActions(editor(2026, 9), "2026-09-", september);

    await act(async () => { captured.current!.promoteScope.deletionReview.setConfirmed(true); });
    expect(captured.current!.promoteScope.promoteBlockedReason).toContain("다른 달로 옮겨진");

    await act(async () => { await captured.current!.handleScenarioPromote(); });

    expect(mocks.deleteSchedulesBatch).not.toHaveBeenCalled();
    expect(mocks.saveSchedulesBatch).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalledWith(expect.stringContaining("다른 달로 옮겨진"));
  });

  it("같은 달의 시나리오는 그대로 반영한다(삭제 먼저)", async () => {
    const august = [row("live-aug", "2026-08-03")];
    const captured = renderActions(editor(2026, 8), "2026-08-", august);
    expect(captured.current!.promoteScope.promoteBlockedReason).toBeNull();

    await act(async () => { await captured.current!.handleScenarioPromote(); });

    expect(mocks.deleteSchedulesBatch).toHaveBeenCalledWith(["live-aug"]);
    expect(mocks.saveSchedulesBatch).toHaveBeenCalledTimes(1);
  });
});
