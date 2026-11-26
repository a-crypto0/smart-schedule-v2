// @vitest-environment jsdom
// src/features/settings/components/HolidayPanel.test.tsx
// 공휴일 관리 — 실패를 성공처럼 보이지 않는지(A4-002), 이미 저장된 근무의 가산이 바뀌지 않는다는
// 사실과 할 일을 알리는지, 삭제를 묻는지, 불러온 해를 목록에 보여 주는지(A6-006).
// API 키는 "저장됨" 여부만 받고 원문을 화면에 올리지 않는지(B5-027).
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Holiday } from "@/types";

const services = vi.hoisted(() => ({
  isHolidayApiKeyConfigured: vi.fn(async () => true),
  saveApiKey: vi.fn(),
  subscribeHolidaysByYear: vi.fn(),
  fetchAndSaveHolidays: vi.fn(),
  addHoliday: vi.fn(),
  deleteHoliday: vi.fn(async () => {}),
}));
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("@/services/holiday.service", () => {
  // 화면은 `instanceof`로 실패한 달을 꺼낸다. 진짜 모듈은 Firebase를 불러와 여기서는 같은 모양의
  // 클래스를 둔다 — 테스트가 생성자를 진짜 타입으로 부르므로 시그니처가 바뀌면 tsc가 잡는다.
  class HolidayImportError extends Error {
    constructor(readonly year: number, readonly failedMonths: number[]) {
      super("holiday-import-failed");
    }
  }
  return { ...services, HolidayImportError };
});
vi.mock("react-hot-toast", () => ({ default: toastMock }));

const { HolidayPanel } = await import("./HolidayPanel");
const { HolidayImportError } = await import("@/services/holiday.service");

const YEAR = new Date().getFullYear();
const NEXT = YEAR + 1;

/** 구독한 연도마다 그 해 공휴일을 돌려준다 — 목록이 어느 해를 보여 주는지 확인하려고. */
function holidaysByYear(byYear: Record<number, Holiday[]>) {
  services.subscribeHolidaysByYear.mockImplementation((year: number, cb: (list: Holiday[]) => void) => {
    cb(byYear[year] ?? []);
    return () => {};
  });
}

const fetchButton = () => screen.getByRole("button", { name: "불러오기" }) as HTMLButtonElement;

async function renderPanel() {
  render(<HolidayPanel />);
  // API 키를 읽어야 불러오기 단추가 열린다.
  await waitFor(() => expect(fetchButton().disabled).toBe(false));
}

async function importYear(year: number) {
  fireEvent.change(screen.getAllByRole("combobox")[0], { target: { value: String(year) } });
  fireEvent.click(fetchButton());
  await waitFor(() => expect(services.fetchAndSaveHolidays).toHaveBeenCalledWith(year));
  await waitFor(() => expect(fetchButton().disabled).toBe(false));
}

describe("HolidayPanel", () => {
  beforeEach(() => {
    holidaysByYear({ [YEAR]: [{ date: `${YEAR}-10-03`, name: "개천절" }] });
  });
  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it("공휴일을 바꿔도 이미 저장된 근무의 가산은 그대로라고 안내한다", async () => {
    await renderPanel();
    expect(screen.queryByText(/자동 가산/)).toBeNull();
    expect(screen.getByText(/이미 저장된 근무의 가산은 바뀌지 않/)).toBeTruthy();
  });

  it("삭제는 날짜·이름을 보여 묻고, 취소하면 지우지 않는다", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    await renderPanel();

    fireEvent.click(screen.getByRole("button", { name: `${YEAR}-10-03 개천절 삭제` }));
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(confirmSpy.mock.calls[0][0]).toContain(`${YEAR}-10-03 개천절`);
    expect(confirmSpy.mock.calls[0][0]).toContain("이미 저장된 근무의 가산은 바뀌지 않습니다");
    expect(services.deleteHoliday).not.toHaveBeenCalled();

    confirmSpy.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: `${YEAR}-10-03 개천절 삭제` }));
    await waitFor(() => expect(services.deleteHoliday).toHaveBeenCalledWith(`${YEAR}-10-03`));
    await waitFor(() => expect(toastMock.success).toHaveBeenCalled());
    expect(toastMock.success.mock.calls[0][0]).toContain("다시 저장");
  });

  it("다른 해를 불러오면 목록도 그 해로 바뀐다", async () => {
    holidaysByYear({
      [YEAR]: [{ date: `${YEAR}-10-03`, name: "개천절" }],
      [NEXT]: [{ date: `${NEXT}-01-01`, name: "신정" }],
    });
    services.fetchAndSaveHolidays.mockResolvedValue({ count: 1, changedDates: [`${NEXT}-01-01`] });
    await renderPanel();

    await importYear(NEXT);
    await waitFor(() => expect(screen.getByText(`${NEXT}-01-01`)).toBeTruthy());
    expect(screen.queryByText(`${YEAR}-10-03`)).toBeNull();
    expect((screen.getByRole("combobox", { name: "조회 연도" }) as HTMLSelectElement).value).toBe(String(NEXT));
    // 새로 저장한 날짜를 알리고 그날 근무를 다시 저장하라고 한다.
    expect(toastMock.success.mock.calls[0][0]).toContain(`${NEXT}-01-01`);
    expect(toastMock.success.mock.calls[0][0]).toContain("다시 저장");
  });

  it("일부 달이 실패하면 실패한 달과 '저장하지 않음'을 오류로 알린다", async () => {
    services.fetchAndSaveHolidays.mockRejectedValue(new HolidayImportError(YEAR, [3, 9]));
    await renderPanel();

    await importYear(YEAR);
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(toastMock.error).toHaveBeenCalledTimes(1);
    expect(toastMock.error.mock.calls[0][0]).toContain("3·9월");
    expect(toastMock.error.mock.calls[0][0]).toContain("아무것도 저장하지 않았습니다");
  });

  it("12개월이 모두 실패하면 API 키를 확인하라고 한다", async () => {
    services.fetchAndSaveHolidays.mockRejectedValue(
      new HolidayImportError(YEAR, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]),
    );
    await renderPanel();

    await importYear(YEAR);
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(toastMock.error.mock.calls[0][0]).toContain("API 키");
  });

  it("0건이면 성공으로 보이지 않는다", async () => {
    services.fetchAndSaveHolidays.mockResolvedValue({ count: 0, changedDates: [] });
    await renderPanel();

    await importYear(YEAR);
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(toastMock.error.mock.calls[0][0]).toContain("아무것도 저장하지 않았습니다");
  });

  // B5-027: 예전에는 관리자 브라우저가 settings/apiConfig를 직접 읽어 키 원문을 입력칸에 채웠다.
  it("저장된 키는 화면에 오지 않는다 — 입력칸은 비어 있고 '저장된 키가 있습니다'만 보인다", async () => {
    await renderPanel();
    const input = screen.getByRole("textbox", { name: "공공데이터포털 API 키" }) as HTMLInputElement;
    expect(input.value).toBe("");
    expect(input.placeholder).toBe("새 인증키 입력(바꿀 때만)");
    expect(screen.getByRole("status").textContent).toContain("저장된 키가 있습니다");
    expect(services.isHolidayApiKeyConfigured).toHaveBeenCalledTimes(1);
  });

  it("저장된 키가 없으면 불러오기를 막고 키를 넣으라고 한다", async () => {
    services.isHolidayApiKeyConfigured.mockResolvedValueOnce(false);
    render(<HolidayPanel />);
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("저장된 키가 없습니다"));
    expect(fetchButton().disabled).toBe(true);
  });

  it("키 상태를 확인하지 못해도 불러오기는 막지 않는다 — 키가 없으면 서버가 실패로 알린다", async () => {
    services.isHolidayApiKeyConfigured.mockRejectedValueOnce(new Error("offline"));
    render(<HolidayPanel />);
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("확인하지 못했습니다"));
    expect(fetchButton().disabled).toBe(false);
  });

  it("새 키를 저장하면 앞뒤 공백을 빼고 보내며 입력칸을 비운다. 빈 칸은 저장할 수 없다", async () => {
    services.isHolidayApiKeyConfigured.mockResolvedValueOnce(false);
    services.saveApiKey.mockResolvedValue(undefined);
    render(<HolidayPanel />);
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("저장된 키가 없습니다"));
    const saveButton = screen.getByRole("button", { name: "저장" }) as HTMLButtonElement;
    expect(saveButton.disabled).toBe(true);

    const input = screen.getByRole("textbox", { name: "공공데이터포털 API 키" }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "  new-key  " } });
    fireEvent.click(saveButton);
    await waitFor(() => expect(services.saveApiKey).toHaveBeenCalledWith("new-key"));
    await waitFor(() => expect(input.value).toBe(""));
    expect(screen.getByRole("status").textContent).toContain("저장된 키가 있습니다");
    expect(fetchButton().disabled).toBe(false);
  });

  it("값이 같은 재동기화는 바뀐 것이 없다고 알린다", async () => {
    services.fetchAndSaveHolidays.mockResolvedValue({ count: 17, changedDates: [] });
    await renderPanel();

    await importYear(YEAR);
    expect(toastMock.success.mock.calls[0][0]).toContain("바뀐 것이 없습니다");
    expect(toastMock.success.mock.calls[0][0]).not.toContain("다시 저장");
  });
});
