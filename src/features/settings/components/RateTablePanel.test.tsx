// src/features/settings/components/RateTablePanel.test.tsx
// @vitest-environment jsdom
// 단가표 — 그 해에 지난 달이 있으면 바꾸기 전에 지난 달 장기요양 금액도 바뀐다고 알리고 묻는다(설계 D6-02).
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UnitPrice } from "@/types";
import { LTC_MONTHLY_LIMIT_SERVICE } from "@/domain/service/ltcMonthlyLimit";

const services = vi.hoisted(() => ({
  subscribeUnitPricesByYear: vi.fn(),
  saveUnitPrice: vi.fn(async () => {}),
  deleteUnitPrice: vi.fn(async () => {}),
  saveUnitPricesBatch: vi.fn(async () => {}),
  fetchUnitPricesByYear: vi.fn(async () => [] as UnitPrice[]),
  deleteUnitPricesBatch: vi.fn(async () => {}),
}));
vi.mock("@/services/unit-price.service", () => services);
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const { RateTablePanel } = await import("./RateTablePanel");

const PRICE: UnitPrice = {
  id: "p1", year: 2026, service: "방문요양", grade: "공통", minMinutes: 30, maxMinutes: 60, basePrice: 16000,
} as UnitPrice;
const LIMIT_3: UnitPrice = {
  id: "limit3", year: 2026, service: LTC_MONTHLY_LIMIT_SERVICE, grade: "3등급", minMinutes: 0, maxMinutes: 0, basePrice: 1_500_000,
} as UnitPrice;

let confirmSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 9));
  services.subscribeUnitPricesByYear.mockImplementation((year: number, cb: (rows: UnitPrice[]) => void) => {
    cb(year === 2026 ? [PRICE, LIMIT_3] : []);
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
  fireEvent.change(screen.getByPlaceholderText("예: 41,820"), { target: { value: "20000" } });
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

// 등급별 재가급여 월 한도액 — 대상자는 등급·데이케어 가산만 갖고 한도는 여기서 계산한다(사용자 결정 2026-12-16).
describe("RateTablePanel 등급별 월 한도액", () => {
  const limitInput = (grade: string) => screen.getByRole("textbox", { name: `${grade} 월 한도액` }) as HTMLInputElement;

  it("등급마다 한 칸 — 저장된 한도액과 데이케어 가산 때 금액을 보이고, 한도액 행은 방문 단가 구간으로 세지 않는다", () => {
    render(<RateTablePanel />);
    expect(limitInput("3등급").value).toBe("1,500,000");
    expect(limitInput("1등급").value).toBe("");
    const row3 = limitInput("3등급").closest("tr")!;
    expect(row3.textContent).toContain("+20% 1,800,000원");
    expect(limitInput("인지지원등급").closest("tr")!.textContent).toContain("가산 없음");
    expect(screen.getAllByText("1개 구간")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "한도액 저장" })).toHaveProperty("disabled", true);
  });

  it("고친 칸만 저장한다 — 지난 달이 있으면 먼저 묻고, 빈 칸으로 지운 등급은 지운다", async () => {
    confirmSpy.mockReturnValue(true);
    render(<RateTablePanel />);
    fireEvent.change(limitInput("1등급"), { target: { value: "2,069,900" } });
    fireEvent.change(limitInput("3등급"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "한도액 저장" }));
    expect(confirmSpy).toHaveBeenCalledWith(expect.stringMatching(/2026년 등급별 월 한도액을 저장할까요\?[\s\S]*1~11월의 요양급여 잔여도/));
    await waitFor(() => expect(services.deleteUnitPricesBatch).toHaveBeenCalledWith(["limit3"]));
    expect(services.saveUnitPricesBatch).toHaveBeenCalledWith([
      { year: 2026, service: LTC_MONTHLY_LIMIT_SERVICE, grade: "1등급", minMinutes: 0, maxMinutes: 0, basePrice: 2_069_900 },
    ]);
  });

  // 칸은 숫자만 받고 쉼표로 자릿수를 보인다(components/ui/NumberInput) — 글자는 들어가지 않아 저장 검증까지 가지 않는다.
  it("글자는 칸에 들어가지 않고, 숫자는 쉼표로 자릿수를 나눠 보인다", () => {
    render(<RateTablePanel />);
    fireEvent.change(limitInput("2등급"), { target: { value: "백만" } });
    expect(limitInput("2등급").value).toBe("");
    fireEvent.change(limitInput("2등급"), { target: { value: "1520700원" } });
    expect(limitInput("2등급").value).toBe("1,520,700");
  });
});
