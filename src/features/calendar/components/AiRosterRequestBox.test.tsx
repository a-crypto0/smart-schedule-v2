// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AutoRosterInput } from "@/domain/schedule/autoRosterTypes";
import type { RosterInstruction, RosterInstructionResult } from "@/domain/schedule/rosterInstruction";
import type { Client, Schedule, Worker } from "@/types";

const mocks = vi.hoisted(() => ({ configured: vi.fn(), parse: vi.fn(), build: vi.fn() }));
vi.mock("@/services/ai-roster.service", () => ({ fetchRosterAiConfigured: mocks.configured, parseRosterInstruction: mocks.parse }));
vi.mock("@/domain/schedule/aiRosterAdjustment", () => ({ buildAiRosterAdjustmentPlan: mocks.build }));
import { AiRosterRequestBox } from "./AiRosterRequestBox";

const instruction: RosterInstruction = { clientId: "c1", workerId: "w1", service: "돌봄코치", dates: [{ kind: "everyWeekday", weekday: 3 }], action: "extend", startTime: null, endTime: null, extraMinutes: 60, sourceText: "수요일 1시간 늘려줘" };
const before = { date: "2026-09-02", clientName: "김지원", workerName: "지원인력", service: "돌봄코치", startTime: "09:00", endTime: "12:00" } as Schedule;
const after = { ...before, endTime: "13:00" };
const input = {} as AutoRosterInput;
const baseProps = {
  year: 2026, month: 9, clients: [{ id: "c1", name: "김지원" }] as Client[], workers: [{ id: "w1", name: "지원인력", role: "worker", isActive: true }] as Worker[],
  contextKey: "initial", blocked: false, applying: false, loadInput: vi.fn(async () => input), onCreateScenario: vi.fn(async () => "saved"),
};

describe("AI 근무표 요청 검토", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.configured.mockResolvedValue(true);
    mocks.parse.mockResolvedValue({ instructions: [instruction], clarification: "" });
    mocks.build.mockReturnValue({ snapshot: [after], changes: [{ kind: "change", before, after, sourceText: "수요일 1시간 연장" }], skipped: [], softLimitHits: [] });
  });

  it("직접 요청할 때만 해석하고 전후를 보여준 뒤 시나리오로 넘긴다", async () => {
    render(<AiRosterRequestBox {...baseProps} />);
    await waitFor(() => expect((screen.getByLabelText("조정 요청") as HTMLTextAreaElement).disabled).toBe(false));
    expect(mocks.parse).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("조정 요청"), { target: { value: "수요일 돌봄코치를 1시간 늘려줘" } });
    fireEvent.click(screen.getByRole("button", { name: "AI 조정안 만들기" }));
    await screen.findByText(/후:.*13:00/);
    expect(mocks.parse).toHaveBeenCalledWith(expect.objectContaining({ text: "수요일 돌봄코치를 1시간 늘려줘", clients: [{ id: "c1", name: "김지원" }], workers: [{ id: "w1", name: "지원인력" }] }));
    expect(baseProps.loadInput).toHaveBeenCalledWith(["w1"]);
    expect(baseProps.onCreateScenario).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "시나리오 새 창에서 검토" }));
    expect(baseProps.onCreateScenario).toHaveBeenCalledWith("AI 조정 9월", [after]);
  });

  it("모호한 요청은 안내만 보여주고 추가 근무 조회를 하지 않는다", async () => {
    mocks.parse.mockResolvedValue({ instructions: [], clarification: "몇 시간을 늘릴까요?" });
    render(<AiRosterRequestBox {...baseProps} />);
    await waitFor(() => expect((screen.getByLabelText("조정 요청") as HTMLTextAreaElement).disabled).toBe(false));
    fireEvent.change(screen.getByLabelText("조정 요청"), { target: { value: "돌봄코치를 늘려줘" } });
    fireEvent.click(screen.getByRole("button", { name: "AI 조정안 만들기" }));
    await screen.findByText("몇 시간을 늘릴까요?");
    expect(baseProps.loadInput).not.toHaveBeenCalled();
    expect(mocks.build).not.toHaveBeenCalled();
  });

  it("대상 월이 바뀌면 도착이 늦은 응답을 버린다", async () => {
    let resolve!: (value: RosterInstructionResult) => void;
    mocks.parse.mockImplementation(() => new Promise<RosterInstructionResult>((done) => { resolve = done; }));
    const view = render(<AiRosterRequestBox {...baseProps} />);
    await waitFor(() => expect((screen.getByLabelText("조정 요청") as HTMLTextAreaElement).disabled).toBe(false));
    fireEvent.change(screen.getByLabelText("조정 요청"), { target: { value: "수요일 1시간 늘려줘" } });
    fireEvent.click(screen.getByRole("button", { name: "AI 조정안 만들기" }));
    view.rerender(<AiRosterRequestBox {...baseProps} month={10} contextKey="next-month" />);
    await act(async () => { resolve({ instructions: [instruction], clarification: "" }); });
    expect(baseProps.loadInput).not.toHaveBeenCalled();
    expect(screen.queryByText(/후:/)).toBeNull();
  });

  it("키가 없으면 AI 입력을 막고 기본 자동 생성 안내를 표시한다", async () => {
    mocks.configured.mockResolvedValue(false);
    render(<AiRosterRequestBox {...baseProps} />);
    await screen.findByText("AI 요청 기능이 설정되지 않았습니다. 기본 자동 생성은 사용할 수 있습니다.");
    expect((screen.getByLabelText("조정 요청") as HTMLTextAreaElement).disabled).toBe(true);
    expect(mocks.parse).not.toHaveBeenCalled();
  });
});
