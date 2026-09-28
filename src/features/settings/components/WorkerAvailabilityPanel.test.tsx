// @vitest-environment jsdom
// src/features/settings/components/WorkerAvailabilityPanel.test.tsx
// 이 화면의 저장은 **배열 전체 교체**다 — `saveMonthUnavailability(workerId, monthKey, next)`가
// 그 달 문서를 통째로 덮는다. 그래서 화면이 들고 있는 배열과 `monthKey`가 한 달이라도
// 어긋나면 그 순간의 클릭 한 번이 **다른 달의 근무 불가를 지운다.** 표시 오류가 아니라
// 되돌릴 수 없는 쓰기라 아래 두 테스트가 그 어긋남을 고정한다.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UnavailableBlock, WeeklyWindows, Worker } from "@/types";

const services = vi.hoisted(() => ({
  fetchWorkerAvailability: vi.fn(),
  saveMonthUnavailability: vi.fn(
    async (_workerId: string, _monthKey: string, _blocks: { date: string }[]) => {},
  ),
  saveWeeklyAvailability: vi.fn(async () => {}),
  clearMonthUnavailability: vi.fn(async () => {}),
  subscribeWorkers: vi.fn(),
  fetchAiConfigured: vi.fn(async () => false),
}));

vi.mock("@/services/worker-availability.service", () => ({
  fetchWorkerAvailability: services.fetchWorkerAvailability,
  saveMonthUnavailability: services.saveMonthUnavailability,
  saveWeeklyAvailability: services.saveWeeklyAvailability,
  clearMonthUnavailability: services.clearMonthUnavailability,
}));
vi.mock("@/services/settings.service", () => ({ subscribeWorkers: services.subscribeWorkers }));
vi.mock("@/services/ai-parse.service", () => ({ fetchAiConfigured: services.fetchAiConfigured }));
vi.mock("react-hot-toast", () => ({
  default: { success: vi.fn(), error: vi.fn() },
}));

import { WorkerAvailabilityPanel } from "@/features/settings/components/WorkerAvailabilityPanel";

const worker = (id: string, name: string, roles: Worker["roles"] = ["worker"]): Worker => ({
  id,
  name,
  role: roles![0],
  roles,
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
});

interface Snapshot {
  month?: { byWorker: Record<string, UnavailableBlock[]> };
  weeklyByWorker: Record<string, WeeklyWindows>;
}

/** monthKey별로 응답 시점을 직접 잡는다 — 경합은 "언제 도착하느냐"가 전부다. */
function deferredFetches() {
  const pending = new Map<string, (snapshot: Snapshot) => void>();
  services.fetchWorkerAvailability.mockImplementation(
    (monthKey: string) => new Promise<Snapshot>((resolve) => pending.set(monthKey, resolve)),
  );
  return {
    resolve(monthKey: string, byWorker: Record<string, UnavailableBlock[]>) {
      const settle = pending.get(monthKey);
      if (!settle) throw new Error(`${monthKey} 조회가 아직 나가지 않았습니다`);
      pending.delete(monthKey);
      settle({ month: { byWorker }, weeklyByWorker: {} });
    },
    has: (monthKey: string) => pending.has(monthKey),
  };
}

const savedBlocks = () => services.saveMonthUnavailability.mock.calls.at(-1)!;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-03-15T00:00:00.000Z"));
  services.subscribeWorkers.mockImplementation((cb: (workers: Worker[]) => void) => {
    cb([worker("w1", "김가순"), worker("admin-1", "관리자", ["admin"])]);
    return () => {};
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("WorkerAvailabilityPanel — 달을 넘기는 중의 경합", () => {
  it("늦게 도착한 이전 달 응답이 지금 달의 근무 불가를 덮어쓰지 않는다", async () => {
    const fetches = deferredFetches();
    render(<WorkerAvailabilityPanel />);
    fireEvent.click(screen.getByText("김가순"));

    // 3월 조회가 나간 상태에서 4월로 넘어간다 — 3월 응답은 아직 도착하지 않았다.
    expect(fetches.has("2026-03")).toBe(true);
    fireEvent.click(screen.getByText("다음"));
    await waitFor(() => expect(fetches.has("2026-04")).toBe(true));

    // 4월이 먼저 도착하고, 3월이 **뒤늦게** 도착한다.
    fetches.resolve("2026-04", { w1: [{ date: "2026-04-05" }] });
    await screen.findByRole("button", { name: "5", pressed: true });
    fetches.resolve("2026-03", { w1: [{ date: "2026-03-10" }] });

    // 이 시점에 화면은 4월이고, 4월 5일이 표시돼 있어야 한다.
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "5" }).getAttribute("aria-pressed")).toBe("true");
    });

    fireEvent.click(screen.getByRole("button", { name: "20" }));

    await waitFor(() => expect(services.saveMonthUnavailability).toHaveBeenCalled());
    const [workerId, monthKey, next] = savedBlocks();
    expect(workerId).toBe("w1");
    expect(monthKey).toBe("2026-04");
    // ⚠️ 여기가 핵심이다. 늦게 온 3월 배열이 남아 있으면 4월 문서가 3월 날짜로 덮인다.
    expect(next.map((block) => block.date)).toEqual(["2026-04-05", "2026-04-20"]);
  });

  it("아직 불러오지 못한 달에는 날짜를 누를 수 없다", async () => {
    // 빈 배열 상태에서 저장하면 그 달의 실제 근무 불가가 통째로 지워진다.
    const fetches = deferredFetches();
    render(<WorkerAvailabilityPanel />);
    fireEvent.click(screen.getByText("김가순"));
    fetches.resolve("2026-03", { w1: [{ date: "2026-03-10" }] });
    await screen.findByRole("button", { name: "10", pressed: true });

    fireEvent.click(screen.getByText("다음"));
    await waitFor(() => expect(fetches.has("2026-04")).toBe(true));

    // 4월 응답 전에는 눌러도 아무 일이 없어야 한다.
    fireEvent.click(screen.getByRole("button", { name: "20" }));
    expect(services.saveMonthUnavailability).not.toHaveBeenCalled();
  });
});

describe("WorkerAvailabilityPanel — 목록 구성", () => {
  it("지원인력만 목록에 넣는다 — 관리자에게 근무 불가를 붙일 수 없게", () => {
    // 이 목록은 AI 붙여넣기 상자의 이름 매칭에도 쓰인다. 관리자가 섞여 있으면
    // 문자에 적힌 이름이 관리자 계정에 매칭돼 근무 불가가 붙을 수 있다.
    deferredFetches();
    render(<WorkerAvailabilityPanel />);
    expect(screen.getByText("김가순")).toBeTruthy();
    expect(screen.queryByText("관리자")).toBeNull();
  });
});
