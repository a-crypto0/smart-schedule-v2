// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkerScheduleViewer } from "./WorkerScheduleViewer";

const fetchSchedulesByWorkers = vi.fn();
vi.mock("@/services/schedule.service", () => ({ fetchSchedulesByWorkers: (...args: unknown[]) => fetchSchedulesByWorkers(...args) }));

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
});
