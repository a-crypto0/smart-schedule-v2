// src/features/settings/components/WorkerAvailabilityPanel.reasons.test.tsx
// @vitest-environment jsdom
// 근무 불가 사유를 보고 고치는 화면(설계 D4-07·실행 목록 E23) — '이달 한눈에'는 칸에 사유를 싣지 않고 눌러서 보이며,
// '한 사람씩'은 한 건씩 사유를 고치고 지운다. 저장은 그 인력의 그 달 목록 통째 교체라(경합은 WorkerAvailabilityPanel.test.tsx)
// 여기서는 보낸 배열이 고친 한 건만 바뀌었는지를 본다.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import toast from "react-hot-toast";
import type { UnavailableBlock, WeeklyWindows, Worker } from "@/types";

const services = vi.hoisted(() => ({
  fetchWorkerAvailability: vi.fn(),
  saveMonthUnavailability: vi.fn(
    async (_workerId: string, _monthKey: string, _blocks: UnavailableBlock[]) => {},
  ),
  saveWeeklyAvailability: vi.fn(async (_workerId: string, _weekly: WeeklyWindows) => {}),
  unsetWeeklyAvailability: vi.fn(async (_workerId: string) => {}),
  clearMonthUnavailability: vi.fn(async () => {}),
  subscribeWorkers: vi.fn(),
  fetchAiConfigured: vi.fn(async () => false),
}));

vi.mock("@/services/worker-availability.service", () => ({
  fetchWorkerAvailability: services.fetchWorkerAvailability,
  saveMonthUnavailability: services.saveMonthUnavailability,
  saveWeeklyAvailability: services.saveWeeklyAvailability,
  unsetWeeklyAvailability: services.unsetWeeklyAvailability,
  clearMonthUnavailability: services.clearMonthUnavailability,
}));
vi.mock("@/services/worker-directory.service", () => ({ subscribeWorkers: services.subscribeWorkers }));
vi.mock("@/services/ai-parse.service", () => ({ fetchAiConfigured: services.fetchAiConfigured }));
vi.mock("react-hot-toast", () => ({
  default: { success: vi.fn(), error: vi.fn() },
}));

import { WorkerAvailabilityPanel } from "@/features/settings/components/WorkerAvailabilityPanel";

const worker = (id: string, name: string): Worker => ({
  id,
  name,
  role: "worker",
  roles: ["worker"],
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
});

// 2026-03-01은 일요일 — 10일(화)·12일(목)·5일(목).
function serve(byWorker: Record<string, UnavailableBlock[]>) {
  services.fetchWorkerAvailability.mockResolvedValue({ month: { byWorker }, weeklyByWorker: {} });
}

const savedBlocks = () => services.saveMonthUnavailability.mock.calls.at(-1)!;

async function openPerson(name: string) {
  fireEvent.click(screen.getByRole("button", { name: "한 사람씩" }));
  fireEvent.click(screen.getByText(name));
  await screen.findByRole("heading", { name: "3월 근무 불가" });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-03-15T00:00:00.000Z"));
  services.subscribeWorkers.mockImplementation((cb: (workers: Worker[]) => void) => {
    cb([worker("w1", "김가순"), worker("w2", "이나래"), worker("w3", "박다온")]);
    return () => {};
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("WorkerAvailabilityPanel — 이달 한눈에", () => {
  beforeEach(() => {
    serve({
      w1: [
        { date: "2026-03-10", reason: "병원" },
        { date: "2026-03-12", startTime: "14:00", endTime: "18:00", reason: "교육" },
        { date: "2026-03-12", startTime: "09:00", endTime: "10:00" },
      ],
      w2: [{ date: "2026-03-05" }],
    });
  });

  it("행은 근무 불가가 있는 사람만 — 칸에는 시간만 싣고 사유는 누르면 보인다", async () => {
    render(<WorkerAvailabilityPanel />);
    const table = await screen.findByRole("table", { name: /3월 근무 불가 — 지원인력별 날짜/ });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getByRole("rowheader").textContent)).toEqual(["김가순불가 2일", "이나래불가 1일"]);
    expect(within(table).queryByText("박다온")).toBeNull();

    // 화면 공유·인쇄 때 사유가 그대로 보이지 않게 — 칸에는 '종일'·'9–10 +1'만.
    expect(within(table).queryByText("병원")).toBeNull();
    expect(screen.getByRole("button", { name: "김가순 12일(목) 근무 불가" }).textContent).toBe("9–10 +1");

    fireEvent.click(screen.getByRole("button", { name: "김가순 10일(화) 근무 불가" }));
    const detail = screen.getByRole("region", { name: "근무 불가 사유" });
    expect(detail.textContent).toContain("10일(화) · 김가순");
    expect(detail.textContent).toContain("종일 · 병원");

    fireEvent.click(screen.getByRole("button", { name: "김가순 12일(목) 근무 불가" }));
    const items = within(screen.getByRole("region", { name: "근무 불가 사유" })).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual(["09:00–10:00 · 사유 없음", "14:00–18:00 · 교육"]);
  });

  it("이름을 누르면 그 사람의 '한 사람씩' 보기로 간다", async () => {
    render(<WorkerAvailabilityPanel />);
    const table = await screen.findByRole("table", { name: /지원인력별 날짜/ });
    fireEvent.click(within(table).getByRole("button", { name: "이나래" }));

    expect(screen.getByRole("button", { name: "한 사람씩", pressed: true })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "3월 근무 불가" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "5일(목) 종일 사유" })).toBeTruthy();
  });

  it("그 달 근무 불가가 아무도 없으면 그렇게 말한다", async () => {
    serve({});
    render(<WorkerAvailabilityPanel />);
    expect(await screen.findByText("3월에 근무 불가가 적힌 지원인력이 없습니다.")).toBeTruthy();
  });
});

describe("WorkerAvailabilityPanel — 한 사람씩 사유 고치기", () => {
  it("사유 칸을 떠나면 그 한 건의 사유만 바꿔 저장한다 — 바뀐 것이 없으면 보내지 않는다", async () => {
    serve({ w1: [{ date: "2026-03-10", reason: "병원" }, { date: "2026-03-20" }] });
    render(<WorkerAvailabilityPanel />);
    await openPerson("김가순");

    const input = screen.getByRole("textbox", { name: "10일(화) 종일 사유" }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "병원" } });
    fireEvent.blur(input);
    expect(services.saveMonthUnavailability).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "  교육 " } });
    fireEvent.blur(input);
    await waitFor(() => expect(services.saveMonthUnavailability).toHaveBeenCalledTimes(1));
    expect(savedBlocks()).toEqual(["w1", "2026-03", [{ date: "2026-03-10", reason: "교육" }, { date: "2026-03-20" }]]);

    // 빈 칸이면 사유를 뺀다.
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);
    await waitFor(() => expect(services.saveMonthUnavailability).toHaveBeenCalledTimes(2));
    expect(savedBlocks()[2]).toEqual([{ date: "2026-03-10" }, { date: "2026-03-20" }]);
  });

  it("날짜 칸은 틀(시간·사유)대로 넣는다 — 같은 날 종일 표시는 그대로 둔다", async () => {
    serve({ w1: [{ date: "2026-03-12" }] });
    render(<WorkerAvailabilityPanel />);
    await openPerson("김가순");

    fireEvent.click(screen.getByRole("button", { name: "교육" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "시간 지정" }));
    fireEvent.change(screen.getByRole("textbox", { name: "불가 시작" }), { target: { value: "1400" } });
    fireEvent.change(screen.getByRole("textbox", { name: "불가 끝" }), { target: { value: "18" } });
    // 종일만 있는 12일은 이 틀(14–18)과 자리가 달라 눌림이 아니다.
    expect(screen.getByRole("button", { name: "12" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "12" }));

    await waitFor(() => expect(services.saveMonthUnavailability).toHaveBeenCalled());
    expect(savedBlocks()[2]).toEqual([
      { date: "2026-03-12" },
      { date: "2026-03-12", startTime: "14:00", endTime: "18:00", reason: "교육" },
    ]);
  });

  it("끝이 시작보다 이르면 날짜 칸을 막는다", async () => {
    serve({});
    render(<WorkerAvailabilityPanel />);
    await openPerson("김가순");

    fireEvent.click(screen.getByRole("checkbox", { name: "시간 지정" }));
    fireEvent.change(screen.getByRole("textbox", { name: "불가 시작" }), { target: { value: "18" } });
    fireEvent.change(screen.getByRole("textbox", { name: "불가 끝" }), { target: { value: "9" } });
    expect(screen.getByText("끝이 시작보다 늦어야 합니다")).toBeTruthy();
    expect((screen.getByRole("button", { name: "20" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("목록의 '지우기'는 그 한 건만 지운다", async () => {
    serve({ w1: [
      { date: "2026-03-12", startTime: "09:00", endTime: "10:00" },
      { date: "2026-03-12", startTime: "14:00", endTime: "18:00", reason: "교육" },
    ] });
    render(<WorkerAvailabilityPanel />);
    await openPerson("김가순");

    fireEvent.click(screen.getByRole("button", { name: "12일(목) 14:00–18:00 지우기" }));
    await waitFor(() => expect(services.saveMonthUnavailability).toHaveBeenCalled());
    expect(savedBlocks()[2]).toEqual([{ date: "2026-03-12", startTime: "09:00", endTime: "10:00" }]);
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "12일(목) 14:00–18:00 사유" })).toBeNull());
  });

  it("상한보다 긴 옛 사유가 있으면 보내지 않고 그 줄을 줄이라고 알린다", async () => {
    // 서버가 다시 받지 않는다 — 보내면 무엇을 잘못했는지 모른 채 저장이 실패한다.
    const longReason = "가".repeat(25);
    serve({ w1: [{ date: "2026-03-10", reason: longReason }] });
    render(<WorkerAvailabilityPanel />);
    await openPerson("김가순");

    expect(screen.getByText("20자까지 줄여야 저장됩니다")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "20" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(vi.mocked(toast.error).mock.calls[0][0]).toContain("20자를 넘는 줄이 1개");
    expect(services.saveMonthUnavailability).not.toHaveBeenCalled();

    // 줄이면 그 고침이 저장된다.
    const input = screen.getByRole("textbox", { name: "10일(화) 종일 사유" });
    fireEvent.change(input, { target: { value: "병원" } });
    fireEvent.blur(input);
    await waitFor(() => expect(services.saveMonthUnavailability).toHaveBeenCalled());
    expect(savedBlocks()[2]).toEqual([{ date: "2026-03-10", reason: "병원" }]);
  });

  it("목록의 '불가 N일'은 블록 수가 아니라 날짜 수다", async () => {
    serve({ w1: [
      { date: "2026-03-12", startTime: "09:00", endTime: "10:00" },
      { date: "2026-03-12", startTime: "14:00", endTime: "18:00" },
      { date: "2026-03-20" },
    ] });
    render(<WorkerAvailabilityPanel />);
    fireEvent.click(screen.getByRole("button", { name: "한 사람씩" }));
    const item = (await screen.findByText("불가 2일")).closest("button");
    expect(item?.textContent).toContain("김가순");
  });
});

describe("WorkerAvailabilityPanel — 불러오지 못한 달", () => {
  it("이유와 '다시 불러오기'를 보이고, 다시 받으면 띠를 거둔다(A6-032)", async () => {
    services.fetchWorkerAvailability
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValue({ month: { byWorker: { w1: [{ date: "2026-03-10" }] } }, weeklyByWorker: {} });
    render(<WorkerAvailabilityPanel />);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("3월 근무 불가를 불러오지 못했습니다");
    fireEvent.click(within(alert).getByRole("button", { name: "다시 불러오기" }));

    await screen.findByRole("table", { name: /지원인력별 날짜/ });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(services.fetchWorkerAvailability).toHaveBeenCalledTimes(2);
  });
});
