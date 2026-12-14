// src/features/settings/components/WorkerAvailabilityPanel.test.tsx
// @vitest-environment jsdom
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
    resolve(
      monthKey: string,
      byWorker: Record<string, UnavailableBlock[]>,
      weeklyByWorker: Record<string, WeeklyWindows> = {},
    ) {
      const settle = pending.get(monthKey);
      if (!settle) throw new Error(`${monthKey} 조회가 아직 나가지 않았습니다`);
      pending.delete(monthKey);
      settle({ month: { byWorker }, weeklyByWorker });
    },
    has: (monthKey: string) => pending.has(monthKey),
  };
}

const savedBlocks = () => services.saveMonthUnavailability.mock.calls.at(-1)!;

/** '한 사람씩' 보기로 바꾸고(기본은 '이달 한눈에') 이름이 있으면 그 사람을 고른다. */
function showPerson(name?: string) {
  fireEvent.click(screen.getByRole("button", { name: "한 사람씩" }));
  if (name) fireEvent.click(screen.getByText(name));
}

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
    showPerson("김가순");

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
    showPerson("김가순");
    fetches.resolve("2026-03", { w1: [{ date: "2026-03-10" }] });
    await screen.findByRole("button", { name: "10", pressed: true });

    fireEvent.click(screen.getByText("다음"));
    await waitFor(() => expect(fetches.has("2026-04")).toBe(true));

    // 4월 응답 전에는 눌러도 아무 일이 없어야 한다.
    fireEvent.click(screen.getByRole("button", { name: "20" }));
    expect(services.saveMonthUnavailability).not.toHaveBeenCalled();
  });
});

describe("WorkerAvailabilityPanel — 보존 기간(설계 D8-06)", () => {
  it("그 달 끝 + 1년이 지난 달을 열면 지웠다고 알리고, 아직 안 지난 달은 알리지 않는다", async () => {
    services.fetchWorkerAvailability.mockResolvedValue({ month: { byWorker: {} }, weeklyByWorker: {} });
    render(<WorkerAvailabilityPanel />);
    for (let step = 0; step < 12; step += 1) fireEvent.click(screen.getByText("이전"));
    await screen.findByText("2025년 3월");
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(screen.getByText("이전"));
    expect((await screen.findByRole("status")).textContent).toContain("2025년 2월 근무 불가는 보존 기간(1년)이 지나 지웠습니다");
  });
});

describe("WorkerAvailabilityPanel — 목록 구성", () => {
  it("지원인력만 목록에 넣는다 — 관리자에게 근무 불가를 붙일 수 없게", () => {
    // 이 목록은 AI 붙여넣기 상자의 이름 매칭에도 쓰인다. 관리자가 섞여 있으면
    // 문자에 적힌 이름이 관리자 계정에 매칭돼 근무 불가가 붙을 수 있다.
    deferredFetches();
    render(<WorkerAvailabilityPanel />);
    showPerson();
    expect(screen.getByText("김가순")).toBeTruthy();
    expect(screen.queryByText("관리자")).toBeNull();
  });
});

describe("WorkerAvailabilityPanel — 상시 근무 가능 시간대 저장", () => {
  // ⚠️ "미설정(키 없음) = 제약 없음"이고 `{}` = "모든 요일 불가"다. 예전에는 해제한 채 저장하거나
  // 아무것도 바꾸지 않고 저장해도 `{}`가 저장돼, 화면의 "언제든 근무 가능"과 정반대가 됐다(A6-003).
  const MONDAY_ONLY: WeeklyWindows = { 1: [{ startTime: "09:00", endTime: "18:00" }] };

  function openWorker(weeklyByWorker: Record<string, WeeklyWindows>) {
    services.fetchWorkerAvailability.mockResolvedValue({ month: { byWorker: {} }, weeklyByWorker });
    render(<WorkerAvailabilityPanel />);
    showPerson("김가순");
  }
  const saveButton = () => screen.getByRole("button", { name: "상시 가용성 저장" }) as HTMLButtonElement;
  const rangeToggle = () => screen.getByRole("checkbox", { name: /시간대 지정/ }) as HTMLInputElement;

  it("시간대 지정을 끄고 저장하면 미설정으로 되돌린다 — `{}`를 보내지 않는다", async () => {
    openWorker({ w1: MONDAY_ONLY });
    await waitFor(() => expect(rangeToggle().checked).toBe(true));

    fireEvent.click(rangeToggle());
    expect(screen.getByText(/언제든 근무 가능한 것으로 봅니다/)).toBeTruthy();
    fireEvent.click(saveButton());

    await waitFor(() => expect(services.unsetWeeklyAvailability).toHaveBeenCalledWith("w1"));
    expect(services.saveWeeklyAvailability).not.toHaveBeenCalled();
    // 저장 뒤 화면도 미설정이고, 더 바꿀 것이 없으니 다시 누를 수 없다.
    await waitFor(() => expect(saveButton().disabled).toBe(true));
    expect(rangeToggle().checked).toBe(false);
  });

  it("아무것도 바꾸지 않으면 저장할 수 없다 — 미설정이 그대로 남는다", async () => {
    openWorker({});
    // 저장값을 받은 뒤에야 편집기가 나타난다(받기 전엔 미설정인지 알 수 없다).
    await screen.findByRole("checkbox", { name: /시간대 지정/ });
    expect(rangeToggle().checked).toBe(false);
    expect(saveButton().disabled).toBe(true);
    fireEvent.click(saveButton());
    expect(services.saveWeeklyAvailability).not.toHaveBeenCalled();
    expect(services.unsetWeeklyAvailability).not.toHaveBeenCalled();

    // 켜서 바꾸면 그 값으로 저장한다(평일 기본값).
    fireEvent.click(rangeToggle());
    expect(saveButton().disabled).toBe(false);
    fireEvent.click(saveButton());
    await waitFor(() => expect(services.saveWeeklyAvailability).toHaveBeenCalled());
    const [workerId, weekly] = services.saveWeeklyAvailability.mock.calls[0];
    expect(workerId).toBe("w1");
    expect(Object.keys(weekly).map(Number)).toEqual([1, 2, 3, 4, 5]);
  });

  it("저장된 시간대를 그대로 두면 저장할 수 없다", async () => {
    openWorker({ w1: MONDAY_ONLY });
    await waitFor(() => expect(rangeToggle().checked).toBe(true));
    expect(saveButton().disabled).toBe(true);
  });

  it("요일을 전부 끄고 저장하면 '모든 요일 근무 불가'인지 먼저 묻는다", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    try {
      openWorker({ w1: MONDAY_ONLY });
      await waitFor(() => expect(rangeToggle().checked).toBe(true));
      fireEvent.click(screen.getByRole("checkbox", { name: "월요일 가능" }));

      fireEvent.click(saveButton());
      expect(confirmSpy).toHaveBeenCalledTimes(1);
      expect(confirmSpy.mock.calls[0][0]).toContain("김가순님을 모든 요일 근무 불가로 저장할까요?");
      expect(services.saveWeeklyAvailability).not.toHaveBeenCalled();

      // 확인하면 그대로 `{}`(모든 요일 불가)를 저장한다 — 의도한 경우의 길은 남긴다.
      confirmSpy.mockReturnValue(true);
      fireEvent.click(saveButton());
      await waitFor(() => expect(services.saveWeeklyAvailability).toHaveBeenCalledWith("w1", {}));
      expect(services.unsetWeeklyAvailability).not.toHaveBeenCalled();
    } finally {
      confirmSpy.mockRestore();
    }
  });

  it("저장값을 받기 전에는 편집기를 그리지 않는다 — 미설정으로 보이거나 모르는 값을 덮지 않게", async () => {
    // 받기 전의 빈 맵을 편집기가 "해제 상태 — 언제든 근무 가능"으로 그렸고, 그 위에서 켜고 저장하면
    // 본 적 없는 저장값(월요일만)을 평일 기본값으로 덮었다.
    const fetches = deferredFetches();
    render(<WorkerAvailabilityPanel />);
    showPerson("김가순");

    expect(screen.queryByRole("checkbox", { name: /시간대 지정/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "상시 가용성 저장" })).toBeNull();
    expect(screen.queryByText(/언제든 근무 가능한 것으로 봅니다/)).toBeNull();
    expect(screen.getByText(/저장된 시간대를 불러오는 중입니다/)).toBeTruthy();

    fetches.resolve("2026-03", {}, { w1: MONDAY_ONLY });
    await waitFor(() => expect(rangeToggle().checked).toBe(true));
    expect((screen.getByRole("checkbox", { name: "월요일 가능" }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole("checkbox", { name: "화요일 가능" }) as HTMLInputElement).checked).toBe(false);
    expect(saveButton().disabled).toBe(true);
  });

  it("`{}`로 저장된 인력은 목록에 '전 요일 불가'로 표시한다 — 예전 버그로 저장된 사람을 찾게", async () => {
    services.subscribeWorkers.mockImplementation((cb: (workers: Worker[]) => void) => {
      cb([worker("w1", "김가순"), worker("w2", "이나래"), worker("w3", "박다온")]);
      return () => {};
    });
    services.fetchWorkerAvailability.mockResolvedValue({
      month: { byWorker: {} },
      weeklyByWorker: { w1: {}, w2: MONDAY_ONLY },
    });
    render(<WorkerAvailabilityPanel />);
    showPerson();

    const tag = await screen.findByText("전 요일 불가");
    expect(tag.closest("button")?.textContent).toContain("김가순");
    // 시간대가 있는 사람(w2)과 미설정인 사람(w3)에게는 붙지 않는다.
    expect(screen.getAllByText("전 요일 불가")).toHaveLength(1);
  });

  it("편집 중에 다시 불러와도 저장값 기준은 서버 값으로 갱신된다 — 초안은 그대로 둔다", async () => {
    // 예전에는 편집 중이면 재조회 결과를 통째로 버려, 그 사이 `{}`(모든 요일 불가)로 저장된
    // 다른 인력이 화면에서 "언제든 근무 가능"으로 보였고 저장 단추도 잠겨 고칠 수 없었다.
    services.subscribeWorkers.mockImplementation((cb: (workers: Worker[]) => void) => {
      cb([worker("w1", "김가순"), worker("w2", "이나래")]);
      return () => {};
    });
    const fetches = deferredFetches();
    render(<WorkerAvailabilityPanel />);
    fetches.resolve("2026-03", {}, {});
    showPerson("김가순");
    await screen.findByRole("checkbox", { name: /시간대 지정/ });
    fireEvent.click(rangeToggle()); // w1 편집 시작(평일 기본값)

    fireEvent.click(screen.getByText("다음"));
    await waitFor(() => expect(fetches.has("2026-04")).toBe(true));
    fetches.resolve("2026-04", {}, { w2: {} });

    await screen.findByText("전 요일 불가");
    // 편집 중이던 w1의 초안은 재조회가 덮지 않는다.
    expect(rangeToggle().checked).toBe(true);
    expect(saveButton().disabled).toBe(false);

    fireEvent.click(screen.getByText("이나래"));
    await waitFor(() => expect(rangeToggle().checked).toBe(true));
    expect((screen.getByRole("checkbox", { name: "월요일 가능" }) as HTMLInputElement).checked).toBe(false);
    expect(saveButton().disabled).toBe(true);
  });
});
