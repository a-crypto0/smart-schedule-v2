// src/features/settings/components/RateTablePanel.test.tsx
// @vitest-environment jsdom
// 단가표 — 그 해에 지난 달이 있으면 바꾸기 전에 지난 달 장기요양 금액도 바뀐다고 알리고 묻는다(설계 D6-02).
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UnitPrice } from "@/types";

const services = vi.hoisted(() => ({
  subscribeUnitPricesByYear: vi.fn(),
  saveUnitPrice: vi.fn(async () => {}),
  deleteUnitPrice: vi.fn(async () => {}),
  saveUnitPricesBatch: vi.fn(async () => {}),
  fetchUnitPricesByYear: vi.fn(async () => [] as UnitPrice[]),
}));
vi.mock("@/services/unit-price.service", () => services);
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const { RateTablePanel } = await import("./RateTablePanel");

const PRICE: UnitPrice = {
  id: "p1", year: 2026, service: "방문요양", grade: "공통", minMinutes: 30, maxMinutes: 60, basePrice: 16000,
} as UnitPrice;

let confirmSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 9));
  services.subscribeUnitPricesByYear.mockImplementation((year: number, cb: (rows: UnitPrice[]) => void) => {
    cb(year === 2026 ? [PRICE] : []);
    return () => {};
  });
  confirmSpy = vi.spyOn(window, "confirm");
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  confirmSpy.mockRestore();
});

function fillAndSave() {
  fireEvent.click(screen.getByRole("button", { name: "+ 단가 추가" }));
  fireEvent.change(screen.getByPlaceholderText("예: 180"), { target: { value: "60" } });
  fireEvent.change(screen.getByPlaceholderText("예: 360"), { target: { value: "90" } });
  fireEvent.change(screen.getByPlaceholderText("예: 41820"), { target: { value: "20000" } });
  fireEvent.click(screen.getByRole("button", { name: "저장" }));
}

describe("RateTablePanel 지난 달 알림 (설계 D6-02)", () => {
  it("올해 단가표는 지난 달 금액도 바뀐다고 늘 보인다 — 다음 해로 가면 사라진다", () => {
    render(<RateTablePanel />);
    expect(screen.getByRole("note").textContent).toContain("2026년 1~11월의 장기요양 금액도 바뀐 단가로 다시 계산됩니다");
    fireEvent.click(screen.getByRole("button", { name: "다음 연도" }));
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("지난 달이 있는 해에 구간을 더하면 먼저 묻고, 취소하면 저장하지 않는다", () => {
    confirmSpy.mockReturnValue(false);
    render(<RateTablePanel />);
    fillAndSave();
    expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining("2026년 1~11월의 장기요양 금액도"));
    expect(services.saveUnitPrice).not.toHaveBeenCalled();
  });

  it("확인하면 저장한다", async () => {
    confirmSpy.mockReturnValue(true);
    render(<RateTablePanel />);
    fillAndSave();
    await waitFor(() => expect(services.saveUnitPrice).toHaveBeenCalledTimes(1));
  });

  it("지난 달이 없는 해는 묻지 않고 저장한다", async () => {
    render(<RateTablePanel />);
    fireEvent.click(screen.getByRole("button", { name: "다음 연도" }));
    fillAndSave();
    await waitFor(() => expect(services.saveUnitPrice).toHaveBeenCalledTimes(1));
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it("지우기는 언제나 묻고, 지난 달이 있으면 그 알림을 함께 싣는다", async () => {
    confirmSpy.mockReturnValue(true);
    render(<RateTablePanel />);
    fireEvent.click(screen.getByRole("button", { name: "삭제" }));
    expect(confirmSpy).toHaveBeenCalledWith(expect.stringMatching(/단가를 삭제할까요\?[\s\S]*1~11월의 장기요양 금액도/));
    await waitFor(() => expect(services.deleteUnitPrice).toHaveBeenCalledWith("p1"));
  });
});
