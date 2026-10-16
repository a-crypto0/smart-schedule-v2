// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
    render(<WorkerScheduleViewer workers={workers} year={2026} month={9} onClose={vi.fn()} />);
    expect(fetchSchedulesByWorkers).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("지원인력 검색"), { target: { value: "박" } });
    expect(screen.queryByRole("button", { name: "김가순" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "박지원" }));
    await waitFor(() => expect(fetchSchedulesByWorkers).toHaveBeenCalledWith(["w3"], 2026, 9));
    expect(await screen.findByText("08:00~12:00")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "다음 달" }));
    await waitFor(() => expect(fetchSchedulesByWorkers).toHaveBeenCalledWith(["w3"], 2026, 10));
  });

  it("대상자별 현황은 탭을 열 때만 요청하고, 서비스별 시간·장기요양 금액과 익명 대상자를 그린다", async () => {
    fetchSchedulesByWorkers.mockResolvedValue([]);
    fetchWorkerMonthSummary.mockResolvedValue({
      clients: [
        { key: "c0", name: "홍길동", visible: true, hours: 40, bonus: 2, count: 10, services: [{ service: "활동지원", hours: 40, bonus: 2, count: 10 }] },
        { key: "c1", name: "다른 팀 대상자 A", visible: false, hours: 12, bonus: 0, count: 4, amount: 812300, services: [{ service: "방문요양", hours: 12, bonus: 0, count: 4, amount: 812300 }] },
      ],
      totalHours: 52, totalBonus: 2, totalCount: 14, totalAmount: 812300, missingUnitPrice: false,
    });
    render(<WorkerScheduleViewer workers={workers} year={2026} month={9} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "박지원" }));
    await waitFor(() => expect(fetchSchedulesByWorkers).toHaveBeenCalled());
    expect(fetchWorkerMonthSummary).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("tab", { name: "대상자별 현황" }));
    await waitFor(() => expect(fetchWorkerMonthSummary).toHaveBeenCalledWith("w3", 2026, 9));
    expect(await screen.findByText("홍길동")).toBeTruthy();
    expect(screen.getByText("다른 팀 대상자 A")).toBeTruthy();
    expect(screen.getAllByText("812,300원").length).toBeGreaterThan(0);

    // 같은 달로 탭을 다시 열면 창 안 캐시를 쓴다.
    fireEvent.click(screen.getByRole("tab", { name: "달력" }));
    fireEvent.click(screen.getByRole("tab", { name: "대상자별 현황" }));
    expect(fetchWorkerMonthSummary).toHaveBeenCalledTimes(1);
  });
});
