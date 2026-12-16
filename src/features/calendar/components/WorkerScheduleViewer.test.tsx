// src/features/calendar/components/WorkerScheduleViewer.test.tsx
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

  it("인력을 고르면 현황을 한 번 받아 달력 근무를 대상자별 색으로 칠하고, 현황 탭은 그 결과를 재사용한다", async () => {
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

    fireEvent.click(screen.getByRole("tab", { name: "대상자별 현황" }));
    expect(await screen.findByRole("region", { name: "홍길동" })).toBeTruthy();
    expect(screen.getByText("다른 팀 대상자 A")).toBeTruthy();
    expect(screen.getAllByText("812,300원").length).toBeGreaterThan(0);

    // 같은 달로 탭을 다시 열면 창 안 캐시를 쓴다.
    fireEvent.click(screen.getByRole("tab", { name: "달력" }));
    fireEvent.click(screen.getByRole("tab", { name: "대상자별 현황" }));
    expect(fetchWorkerMonthSummary).toHaveBeenCalledTimes(1);
  });
});

// iPhone에서 창 바깥을 탭하면 닫는다(사용자 결정 2026-11-18, A6-072). 옛 바탕은 mousedown만 들었다 — iOS Safari는 누를 수 없는
// 곳(onclick 없는 div)의 탭에 mousedown을 만들지 않아, 어두운 바탕을 눌러도 창이 남았다.
// 앞의 넷(바탕)은 옛 코드에서 실패하고, 뒤의 둘(창 안 누르기·Esc)은 옛 코드에서도 통과한다 — 바꾸지 않은 동작이다.
describe("바깥 누르기로 닫기", () => {
  const renderViewer = () => {
    const onClose = vi.fn();
    render(<WorkerScheduleViewer workers={workers} year={2026} month={9} onClose={onClose} />);
    return {
      onClose,
      backdrop: () => screen.getByTestId("worker-schedule-backdrop"),
      dialog: () => screen.getByRole("dialog", { name: "지원인력 근무표 열람" }),
    };
  };

  it("바탕에 click 처리가 있어 iOS Safari가 탭을 click으로 낸다(React가 onclick을 단다)", () => {
    const { backdrop } = renderViewer();
    expect(typeof backdrop().onclick).toBe("function");
  });

  it("바탕 탭(click)은 닫는다", () => {
    const { onClose, backdrop } = renderViewer();
    fireEvent.click(backdrop());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("창 안에서 누른 채 바탕에서 떼면(click이 둘을 품은 바깥 틀에 온다) 닫지 않는다", () => {
    const { onClose, backdrop } = renderViewer();
    fireEvent.click(backdrop().parentElement as HTMLElement);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("누르는 순간(touchstart·pointerdown·mousedown)에는 닫지 않는다 — 닫힌 뒤 같은 탭이 아래 근무표를 누르지 않게", () => {
    const { onClose, backdrop } = renderViewer();
    fireEvent.touchStart(backdrop());
    fireEvent.pointerDown(backdrop());
    fireEvent.mouseDown(backdrop());
    expect(onClose).not.toHaveBeenCalled();
  });

  it("창 안을 누르면 닫지 않고, 창 안 단추는 그대로 눌린다", () => {
    const { onClose, dialog } = renderViewer();
    fireEvent.pointerDown(dialog());
    fireEvent.touchStart(dialog());
    fireEvent.mouseDown(dialog());
    fireEvent.click(dialog());
    fireEvent.click(screen.getByRole("button", { name: "박지원" }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "박지원" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("열면 창으로 포커스가 가고, Esc는 그대로 닫는다", () => {
    const { onClose } = renderViewer();
    const dialog = screen.getByRole("dialog", { name: "지원인력 근무표 열람" });
    expect(document.activeElement).toBe(dialog);
    // 실제 키는 포커스를 가진 요소에서 문서로 올라간다.
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
