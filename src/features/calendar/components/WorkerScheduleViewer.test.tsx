// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkerScheduleViewer } from "./WorkerScheduleViewer";

const fetchSchedulesByWorkers = vi.fn();
const fetchWorkerMonthSummary = vi.fn();
vi.mock("@/services/schedule.service", () => ({
  fetchSchedulesByWorkers: (...args: unknown[]) => fetchSchedulesByWorkers(...args),
  fetchWorkerMonthSummary: (...args: unknown[]) => fetchWorkerMonthSummary(...args),
}));

const workers = [
  { id: "w1", name: "김가순", role: "worker" as const, isActive: true, createdAt: "2026-01-01" },
  { id: "w3", name: "박지원", role: "worker" as const, isActive: true, createdAt: "2026-01-01" },
];

afterEach(() => { vi.clearAllMocks(); });

describe("다른 팀 지원인력 근무표", () => {
  it("사람을 선택하기 전에는 근무를 읽지 않고, 선택한 한 사람의 월 근무만 요청한다", async () => {
    fetchSchedulesByWorkers.mockResolvedValue([{ id: "s1", date: "2026-09-03", workerId: "w3", service: "활동지원", startTime: "08:00", endTime: "12:00", hours: 4 }]);
    fetchWorkerMonthSummary.mockResolvedValue({ clients: [], totalHours: 0, totalBonus: 0, totalCount: 0, missingUnitPrice: false });
    render(<WorkerScheduleViewer workers={workers} year={2026} month={9} onClose={vi.fn()} />);
    expect(fetchSchedulesByWorkers).not.toHaveBeenCalled();
    expect(fetchWorkerMonthSummary).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("지원인력 검색"), { target: { value: "박" } });
    expect(screen.queryByRole("button", { name: "김가순" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "박지원" }));
    await waitFor(() => expect(fetchSchedulesByWorkers).toHaveBeenCalledWith(["w3"], 2026, 9));
    expect(await screen.findByText("08:00~12:00")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "다음 달" }));
    await waitFor(() => expect(fetchSchedulesByWorkers).toHaveBeenCalledWith(["w3"], 2026, 10));
  });

  it("영문 자판으로 친 검색어는 한글로 바뀌어 보이고 그대로 찾는다", () => {
    render(<WorkerScheduleViewer workers={workers} year={2026} month={9} onClose={vi.fn()} />);
    const input = screen.getByLabelText<HTMLInputElement>("지원인력 검색");
    fireEvent.change(input, { target: { value: "qkr" } });
    expect(input.value).toBe("박");
    expect(screen.queryByRole("button", { name: "김가순" })).toBeNull();
    expect(screen.getByRole("button", { name: "박지원" })).toBeTruthy();
  });

  it("인력을 고르면 현황을 한 번 받아 달력 근무를 대상자별 색으로 칠하고, 달력 아래에 대상자별 현황을 함께 보여 준다", async () => {
    fetchSchedulesByWorkers.mockResolvedValue([
      { id: "s1", date: "2026-09-03", workerId: "w3", service: "활동지원", startTime: "08:00", endTime: "12:00", hours: 4 },
      { id: "s2", date: "2026-09-04", workerId: "w3", service: "방문요양", startTime: "13:00", endTime: "15:00", hours: 2 },
    ]);
    fetchWorkerMonthSummary.mockResolvedValue({
      clients: [
        { key: "c0", name: "홍길동", visible: true, hours: 40, bonus: 2, count: 10, services: [{ service: "활동지원", hours: 40, bonus: 2, count: 10 }], shiftIds: ["s1"] },
        { key: "c1", name: "다른 팀 대상자 A", visible: false, hours: 12, bonus: 0, count: 4, amount: 812300, services: [{ service: "방문요양", hours: 12, bonus: 0, count: 4, amount: 812300 }], shiftIds: ["s2"] },
      ],
      totalHours: 52, totalBonus: 2, totalCount: 14, totalAmount: 812300, missingUnitPrice: false,
    });
    render(<WorkerScheduleViewer workers={workers} year={2026} month={9} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "박지원" }));
    await waitFor(() => expect(fetchWorkerMonthSummary).toHaveBeenCalledWith("w3", 2026, 9));
    const legend = await screen.findByRole("list", { name: "대상자 색 구분" });
    expect(legend.textContent).toContain("홍길동");
    expect(legend.textContent).toContain("다른 팀 대상자 A");
    const first = screen.getByTitle("홍길동 · 활동지원 08:00~12:00");
    const second = screen.getByTitle("다른 팀 대상자 A · 방문요양 13:00~15:00");
    expect(first.style.borderLeftColor).not.toBe("");
    expect(first.style.borderLeftColor).not.toBe(second.style.borderLeftColor);

    // 탭 없이 달력 아래에 현황이 이어진다 — 달력 색과 현황이 같은 요청 하나에서 나온다.
    expect(screen.queryByRole("tab")).toBeNull();
    const summary = screen.getByRole("region", { name: "대상자별 현황" });
    expect(within(summary).getByRole("region", { name: "홍길동" })).toBeTruthy();
    expect(within(summary).getAllByText("812,300원").length).toBeGreaterThan(0);
    expect(fetchWorkerMonthSummary).toHaveBeenCalledTimes(1);
  });

  it("인쇄를 누르면 새 창에 제목·달력·대상자별 현황을 옮겨 인쇄한다", async () => {
    fetchSchedulesByWorkers.mockResolvedValue([{ id: "s1", date: "2026-09-03", workerId: "w3", service: "활동지원", startTime: "08:00", endTime: "12:00", hours: 4 }]);
    fetchWorkerMonthSummary.mockResolvedValue({
      clients: [{ key: "c0", name: "홍길동", visible: true, hours: 4, bonus: 0, count: 1, services: [{ service: "활동지원", hours: 4, bonus: 0, count: 1 }], shiftIds: ["s1"] }],
      totalHours: 4, totalBonus: 0, totalCount: 1, missingUnitPrice: false,
    });
    const written: string[] = [];
    const printWin = { document: { open: vi.fn(), write: (html: string) => written.push(html), close: vi.fn() }, close: vi.fn() };
    const openSpy = vi.spyOn(window, "open").mockReturnValue(printWin as unknown as Window);
    render(<WorkerScheduleViewer workers={workers} year={2026} month={9} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "박지원" }));
    await screen.findByRole("region", { name: "홍길동" });
    fireEvent.click(screen.getByRole("button", { name: "인쇄" }));
    expect(openSpy).toHaveBeenCalledTimes(1);
    const html = written.join("");
    expect(html).toContain("<title>박지원 2026년 9월 근무표</title>");
    expect(html).toContain("08:00~12:00");
    expect(html).toContain("대상자별 현황");
    expect(html).toContain("홍길동");
    openSpy.mockRestore();
  });
});
