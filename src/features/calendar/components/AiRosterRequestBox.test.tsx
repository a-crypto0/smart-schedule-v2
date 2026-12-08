// src/features/calendar/components/AiRosterRequestBox.test.tsx
// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AutoRosterInput } from "@/domain/roster/autoRosterTypes";
import type { RosterInstruction, RosterInstructionResult } from "@/domain/roster/rosterInstruction";
import type { Client, Schedule, Worker } from "@/types";

const mocks = vi.hoisted(() => ({ configured: vi.fn(), parse: vi.fn(), build: vi.fn() }));
vi.mock("@/services/ai-roster.service", () => ({ fetchRosterAiConfigured: mocks.configured, parseRosterInstruction: mocks.parse }));
vi.mock("@/domain/roster/aiRosterAdjustment", () => ({ buildAiRosterAdjustmentPlan: mocks.build }));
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
    // 요청 글에 지원인력 이름이 없으면 지원인력 명단은 보내지 않는다(A5-034)
    expect(mocks.parse).toHaveBeenCalledWith(expect.objectContaining({ text: "수요일 돌봄코치를 1시간 늘려줘", clients: [{ id: "c1", name: "김지원" }], workers: [] }));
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

  it("요청 글에 이름이 나온 지원인력만 보낸다 — 성을 뺀 이름도 알아본다 (A5-034)", async () => {
    const workers = [
      { id: "w1", name: "박철수", role: "worker", isActive: true },
      { id: "w2", name: "김영희", role: "worker", isActive: true },
      { id: "w3", name: "이민호", role: "worker", isActive: true },
    ] as Worker[];
    render(<AiRosterRequestBox {...baseProps} workers={workers} />);
    await waitFor(() => expect((screen.getByLabelText("조정 요청") as HTMLTextAreaElement).disabled).toBe(false));
    fireEvent.change(screen.getByLabelText("조정 요청"), { target: { value: "수요일 돌봄코치를 박철수 대신 영희 선생님으로 바꿔줘" } });
    fireEvent.click(screen.getByRole("button", { name: "AI 조정안 만들기" }));
    await waitFor(() => expect(mocks.parse).toHaveBeenCalled());
    expect(mocks.parse.mock.calls[0][0].workers).toEqual([{ id: "w1", name: "박철수" }, { id: "w2", name: "김영희" }]);
  });

  it("보내기 전에 무엇이 구글 AI로 가는지와 앱이 글을 저장하지 않는다는 것을 알린다 (B5-010)", async () => {
    render(<AiRosterRequestBox {...baseProps} />);
    const notice = await screen.findByText(/구글 AI\(Gemini\)로 보내 읽게 합니다/);
    expect(notice.textContent).toContain("요청 글과, 글에 이름이 나온 대상자·지원인력 이름");
    expect(notice.textContent).toContain("대상자를 한 명만 골랐으면 그 대상자 이름");
    expect(notice.textContent).toContain("이 앱은 보낸 글을 저장하지 않습니다");
    expect(notice.textContent).toContain("누가 언제 보냈는지와 글자 수·해석 건수만");
    expect(mocks.parse).not.toHaveBeenCalled();
  });

  // 사용자 결정 2026-11-30: 대상자를 여럿 골랐으면 요청 글에 이름이 나온 대상자만 보낸다.
  describe("대상자를 여럿 골랐을 때", () => {
    const several = [{ id: "c1", name: "김지원" }, { id: "c2", name: "이수민" }, { id: "c3", name: "박하늘" }] as Client[];

    // 서버가 몇 명을 골랐는지 알아야 '한 명이면 그 사람' 규칙을 줄지 정한다 — Gemini로 보낼 사람은 서버가 고른다.
    it("고른 대상자 전부를 우리 서버로 보낸다 — Gemini에는 서버가 글에 이름이 나온 사람만 보낸다", async () => {
      render(<AiRosterRequestBox {...baseProps} clients={several} />);
      await waitFor(() => expect((screen.getByLabelText("조정 요청") as HTMLTextAreaElement).disabled).toBe(false));
      fireEvent.change(screen.getByLabelText("조정 요청"), { target: { value: "수민 님 수요일 돌봄코치를 1시간 늘려줘" } });
      fireEvent.click(screen.getByRole("button", { name: "AI 조정안 만들기" }));
      await waitFor(() => expect(mocks.parse).toHaveBeenCalled());
      expect(mocks.parse.mock.calls[0][0].clients).toEqual([{ id: "c1", name: "김지원" }, { id: "c2", name: "이수민" }, { id: "c3", name: "박하늘" }]);
    });

    it("글에 대상자 이름이 없으면 보내지 않고 대상자 이름을 적어 달라고 한다", async () => {
      render(<AiRosterRequestBox {...baseProps} clients={several} />);
      await waitFor(() => expect((screen.getByLabelText("조정 요청") as HTMLTextAreaElement).disabled).toBe(false));
      fireEvent.change(screen.getByLabelText("조정 요청"), { target: { value: "모든 대상자의 수요일 돌봄코치를 30분 늘려줘" } });
      fireEvent.click(screen.getByRole("button", { name: "AI 조정안 만들기" }));
      expect((await screen.findByRole("alert")).textContent).toBe("대상자를 여러 명 골랐습니다. 어느 분의 근무인지 요청 글에 대상자 이름을 적어 주세요.");
      expect(mocks.parse).not.toHaveBeenCalled();
      expect(baseProps.loadInput).not.toHaveBeenCalled();
    });

    it("'활동지원' 속 '지원'은 김지원 님 이름이 아니다 — 보내지 않고 대상자 이름을 적어 달라고 한다", async () => {
      render(<AiRosterRequestBox {...baseProps} clients={several} />);
      await waitFor(() => expect((screen.getByLabelText("조정 요청") as HTMLTextAreaElement).disabled).toBe(false));
      fireEvent.change(screen.getByLabelText("조정 요청"), { target: { value: "모든 대상자의 활동지원을 수요일 30분 늘려줘" } });
      fireEvent.click(screen.getByRole("button", { name: "AI 조정안 만들기" }));
      expect((await screen.findByRole("alert")).textContent).toContain("대상자 이름을 적어 주세요");
      expect(mocks.parse).not.toHaveBeenCalled();
    });

    it("고른 대상자가 30명을 넘으면 나눠 고르라고 알리고 보내지 않는다 — 서버가 받는 한도다", async () => {
      const many = Array.from({ length: 31 }, (_, n) => ({ id: `c${n}`, name: `대상자${n}` })) as Client[];
      render(<AiRosterRequestBox {...baseProps} clients={many} />);
      await waitFor(() => expect((screen.getByLabelText("조정 요청") as HTMLTextAreaElement).disabled).toBe(false));
      screen.getByText("고른 대상자가 30명을 넘습니다. 대상자를 나누어 선택해주세요.");
      fireEvent.change(screen.getByLabelText("조정 요청"), { target: { value: "대상자1 수요일 1시간 늘려줘" } });
      expect((screen.getByRole("button", { name: "AI 조정안 만들기" }) as HTMLButtonElement).disabled).toBe(true);
      expect(mocks.parse).not.toHaveBeenCalled();
    });
  });
});
