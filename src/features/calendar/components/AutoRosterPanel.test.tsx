// src/features/calendar/components/AutoRosterPanel.test.tsx
// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AutoRosterInput } from "@/domain/roster/autoRosterTypes";
import type { Client, Schedule, ScenarioWriteInput, Worker } from "@/types";

const mocks = vi.hoisted(() => ({
  build: vi.fn(), axis: vi.fn(), save: vi.fn<(input: ScenarioWriteInput) => Promise<string>>(),
  availability: vi.fn(), prices: vi.fn(), notify: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/domain/roster/autoRosterPlan", () => ({ buildAutoRosterPlan: mocks.build }));
vi.mock("@/services/schedule.service", () => ({ fetchSchedulesByWorkers: mocks.axis }));
vi.mock("@/services/scenario.service", () => ({ saveScenario: mocks.save }));
vi.mock("@/services/worker-availability.service", () => ({ fetchWorkerAvailability: mocks.availability }));
vi.mock("@/services/unit-price.service", () => ({ fetchUnitPricesByYear: mocks.prices }));
vi.mock("react-hot-toast", () => ({ default: mocks.notify }));
vi.mock("./AiRosterRequestBox", () => ({ AiRosterRequestBox: () => <span>AI 입력</span> }));
import { AutoRosterPanel } from "./AutoRosterPanel";

function row(id: string, patch: Partial<Schedule> = {}): Schedule {
  return { id, date: "2026-09-02", clientId: "c1", clientName: "대상자", service: "돌봄코치", workerId: "actual-worker", workerName: "실제 인력", startTime: "09:00", endTime: "12:00", hours: 3, note: "", createdBy: "", updatedBy: "", createdAt: "", updatedAt: "original-time", ...patch };
}
const props = {
  year: 2026, month: 9, holidaySet: new Set<string>(), holidays: [],
  clients: [{ id: "c1", name: "대상자", assignedStaffIds: ["assigned-worker"] }, { id: "c2", name: "다른 대상자" }] as Client[],
  workers: [{ id: "assigned-worker", name: "담당" }, { id: "actual-worker", name: "실제 인력" }] as Worker[],
  selectedClientIds: ["c1"], currentSchedules: [row("auto-0"), row("other", { clientId: "c2" }), row("auto-holiday", { isPublicHolidaySession: true })],
  historicalSchedules: [], historicalLoadFailed: false, historicalLoading: false, patterns: [], onClose: vi.fn(),
};

describe("기본 자동 생성 보존", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.axis.mockResolvedValue([]);
    mocks.availability.mockResolvedValue({ month: undefined, weeklyByWorker: {} });
    mocks.prices.mockResolvedValue([]);
    mocks.save.mockResolvedValue("new-scenario");
    mocks.build.mockReturnValue({ stage1: { additions: [{ write: { date: "2026-09-09", clientId: "c1", workerId: "assigned-worker", service: "돌봄코치", startTime: "09:00", endTime: "12:00", note: "" }, reason: "패턴 유지" }], skipped: [], budgets: [], weeklyWarnings: [], softLimitHits: [] }, stage2: null });
  });

  it("담당·실제 인력을 경계 월까지 조회하고 선택 대상자만 시나리오로 만든다", async () => {
    const popup = { opener: null, document: { title: "", body: {} }, location: { href: "" }, close: vi.fn() };
    const open = vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
    render(<AutoRosterPanel {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "자동 생성 실행" }));
    await screen.findByText("만든 근무 1건");
    expect(mocks.axis).toHaveBeenCalledTimes(3);
    expect(mocks.axis).toHaveBeenCalledWith(["actual-worker", "assigned-worker"], 2026, 8);
    expect(mocks.axis).toHaveBeenCalledWith(["actual-worker", "assigned-worker"], 2026, 10);
    expect((mocks.build.mock.calls[0][0] as AutoRosterInput).clients.map((client) => client.id)).toEqual(["c1"]);
    fireEvent.click(screen.getByRole("button", { name: "시나리오 새 창에서 검토" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledOnce());
    const saved = mocks.save.mock.calls[0][0];
    expect(saved.scopeClientIds).toEqual(["c1"]);
    expect(saved.baseline).toEqual([{ id: "auto-0", clientId: "c1", updatedAt: "original-time", fingerprint: expect.stringMatching(/^[0-9a-f]{16}$/) }]);
    expect(saved.snapshot).toHaveLength(2);
    expect(new Set(saved.snapshot.map((s) => s.id)).size).toBe(2);
    expect(saved.snapshot.every((s) => s.clientId === "c1" && s.hours === 3)).toBe(true);
    expect(open).toHaveBeenCalledOnce();
    expect(props.onClose).toHaveBeenCalledOnce();
    open.mockRestore();
  });

  it("이월 이력을 불러오는 동안 자동 생성을 막는다", () => {
    render(<AutoRosterPanel {...props} historicalLoading />);
    const button = screen.getByRole("button", { name: "자동 생성 실행" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(mocks.axis).not.toHaveBeenCalled();
  });

  it("선택 대상자가 없으면 전체를 추측해 만들지 않는다", () => {
    render(<AutoRosterPanel {...props} selectedClientIds={[]} />);
    expect((screen.getByRole("button", { name: "자동 생성 실행" }) as HTMLButtonElement).disabled).toBe(true);
    expect(mocks.build).not.toHaveBeenCalled();
  });

  it("동일 패널에서 재생성할 때 캐시를 재사용하고 원본 변경 시 제안을 지운다", async () => {
    const view = render(<AutoRosterPanel {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "자동 생성 실행" }));
    await screen.findByText("만든 근무 1건");
    fireEvent.click(screen.getByRole("button", { name: "다시 만들기" }));
    await waitFor(() => expect(mocks.build).toHaveBeenCalledTimes(2));
    expect(mocks.axis).toHaveBeenCalledTimes(3);
    view.rerender(<AutoRosterPanel {...props} currentSchedules={[row("changed")]} />);
    expect(screen.queryByText("만든 근무 1건")).toBeNull();
  });
});
