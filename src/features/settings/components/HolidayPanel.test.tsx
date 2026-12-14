// src/features/settings/components/HolidayPanel.test.tsx
// @vitest-environment jsdom
// 공휴일 관리 — 실패를 성공처럼 보이지 않는지(A4-002), 이미 저장된 근무의 가산이 바뀌지 않는다는
// 사실과 할 일을 알리는지, 삭제를 묻는지, 불러온 해를 목록에 보여 주는지(A6-006).
// API 키는 "저장됨" 여부만 받고 원문을 화면에 올리지 않는지(B5-027).
// 불러오기 결과가 새로 생긴 날·수동이라 둔 날을 닫을 때까지 보이고, 자동 추가 표시가 수동과 다른지(설계 D4-06).
// 바뀐 날짜를 모아 '영향 받는 근무' 칸이 세고 다시 계산하는지 — 지난 달 날짜는 기본으로 뺀다(설계 E32).
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Holiday } from "@/types";
import { HOLIDAY_RECALC_SERVICES } from "@/domain/schedule/scheduleRecalcTargets";

const services = vi.hoisted(() => ({
  isHolidayApiKeyConfigured: vi.fn(async () => true),
  saveApiKey: vi.fn(),
  subscribeHolidaysByYear: vi.fn(),
  fetchAndSaveHolidays: vi.fn(),
  addHoliday: vi.fn(),
  deleteHoliday: vi.fn(async () => {}),
}));
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const recalc = vi.hoisted(() => ({ previewScheduleRecalc: vi.fn(), applyScheduleRecalc: vi.fn() }));
vi.mock("@/services/scheduleRecalc.service", () => recalc);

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
const RECALC_LABEL = "공휴일이 바뀐 날짜 — 이미 저장된 근무";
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
    expect(screen.getByText(/이미 저장된 근무의 가산은 저절로 바뀌지 않/)).toBeTruthy();
  });

  it("삭제는 날짜·이름을 보여 묻고, 취소하면 지우지 않는다", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    await renderPanel();

    fireEvent.click(screen.getByRole("button", { name: `${YEAR}-10-03 개천절 삭제` }));
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(confirmSpy.mock.calls[0][0]).toContain(`${YEAR}-10-03 개천절`);
    expect(confirmSpy.mock.calls[0][0]).toContain("이미 저장된 근무의 가산은 저절로 바뀌지 않습니다");
    expect(services.deleteHoliday).not.toHaveBeenCalled();

    confirmSpy.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: `${YEAR}-10-03 개천절 삭제` }));
    await waitFor(() => expect(services.deleteHoliday).toHaveBeenCalledWith(`${YEAR}-10-03`));
    await waitFor(() => expect(toastMock.success).toHaveBeenCalled());
    expect(toastMock.success.mock.calls[0][0]).toContain("다시 계산");
  });

  it("다른 해를 불러오면 목록도 그 해로 바뀐다", async () => {
    holidaysByYear({
      [YEAR]: [{ date: `${YEAR}-10-03`, name: "개천절" }],
      [NEXT]: [{ date: `${NEXT}-01-01`, name: "신정" }],
    });
    services.fetchAndSaveHolidays.mockResolvedValue({ count: 1, changedDates: [`${NEXT}-01-01`], created: [], keptManual: [] });
    await renderPanel();

    await importYear(NEXT);
    await waitFor(() => expect(screen.getByText(`${NEXT}-01-01`)).toBeTruthy());
    expect(screen.queryByText(`${YEAR}-10-03`)).toBeNull();
    expect((screen.getByRole("combobox", { name: "조회 연도" }) as HTMLSelectElement).value).toBe(String(NEXT));
    // 새로 저장한 날짜를 알리고 그날 근무를 다시 계산하라고 한다.
    expect(toastMock.success.mock.calls[0][0]).toContain(`${NEXT}-01-01`);
    expect(toastMock.success.mock.calls[0][0]).toContain("다시 계산");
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
    services.fetchAndSaveHolidays.mockResolvedValue({ count: 0, changedDates: [], created: [], keptManual: [] });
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

  it("새로 생긴 날과 수동이라 둔 날을 닫을 때까지 보인다 — 없으면 결과 칸이 없다", async () => {
    services.fetchAndSaveHolidays.mockResolvedValue({
      count: 3, changedDates: [`${YEAR}-05-01`],
      created: [{ date: `${YEAR}-05-01`, name: "근로자의날" }],
      keptManual: [{ date: `${YEAR}-06-03`, name: "전국동시지방선거" }],
    });
    await renderPanel();

    await importYear(YEAR);
    const result = screen.getByRole("region", { name: `${YEAR}년 불러오기 결과` });
    expect(result.textContent).toContain("새로 생긴 날 1건");
    expect(result.textContent).toContain(`${YEAR}-05-01 근로자의날`);
    expect(result.textContent).toContain("수동으로 넣은 날이라 그대로 둔 날 1건");
    expect(result.textContent).toContain("불러온 이름: 전국동시지방선거");

    fireEvent.click(within(result).getByRole("button", { name: "닫기" }));
    expect(screen.queryByRole("region", { name: `${YEAR}년 불러오기 결과` })).toBeNull();

    services.fetchAndSaveHolidays.mockResolvedValue({ count: 3, changedDates: [], created: [], keptManual: [] });
    await importYear(YEAR);
    expect(screen.queryByRole("region", { name: `${YEAR}년 불러오기 결과` })).toBeNull();
  });

  it("불러오기가 채운 날은 '자동 추가', 관리자가 넣은 날은 '수동'으로 따로 보인다", async () => {
    holidaysByYear({ [YEAR]: [
      { date: `${YEAR}-05-01`, name: "근로자의날", isAutoAdded: true },
      { date: `${YEAR}-06-03`, name: "센터 휴무", isManual: true },
    ] });
    await renderPanel();

    expect(screen.getByText("자동 추가")).toBeTruthy();
    expect(screen.getAllByText("수동")).toHaveLength(1);
  });

  it("값이 같은 재동기화는 바뀐 것이 없다고 알린다", async () => {
    services.fetchAndSaveHolidays.mockResolvedValue({ count: 17, changedDates: [], created: [], keptManual: [] });
    await renderPanel();

    await importYear(YEAR);
    expect(toastMock.success.mock.calls[0][0]).toContain("바뀐 것이 없습니다");
    expect(toastMock.success.mock.calls[0][0]).not.toContain("다시 계산");
    expect(screen.queryByRole("region", { name: RECALC_LABEL })).toBeNull();
  });

  it("바뀐 날짜를 모아 영향 받는 근무를 세고 다시 계산한다 — 지난 달 날짜는 고를 때만(설계 E32)", async () => {
    const services6 = [...HOLIDAY_RECALC_SERVICES];
    services.fetchAndSaveHolidays.mockResolvedValue({ count: 1, changedDates: [`${YEAR - 1}-12-25`], created: [], keptManual: [] });
    services.addHoliday.mockResolvedValue([`${NEXT}-01-01`]);
    recalc.previewScheduleRecalc.mockResolvedValue({ applied: false, changeCount: 2, byService: { 활동지원: 2 }, months: [`${NEXT}-01`] });
    recalc.applyScheduleRecalc.mockResolvedValue({ applied: true, changeCount: 2, updatedCount: 2, skippedCount: 0, months: [`${NEXT}-01`] });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    await renderPanel();
    expect(screen.queryByRole("region", { name: RECALC_LABEL })).toBeNull();

    await importYear(YEAR - 1);
    fireEvent.change(screen.getByPlaceholderText("공휴일명"), { target: { value: "센터 휴무" } });
    fireEvent.change(document.querySelector('input[type="date"]') as HTMLInputElement, { target: { value: `${NEXT}-01-01` } });
    fireEvent.click(screen.getByRole("button", { name: "추가" }));
    const region = await screen.findByRole("region", { name: RECALC_LABEL });
    await waitFor(() => expect(region.textContent).toContain(`바뀐 날짜: ${YEAR - 1}-12-25, ${NEXT}-01-01`));

    fireEvent.click(within(region).getByRole("button", { name: "영향 받는 근무 세기" }));
    await within(region).findByText(/근무 2건의 가산/);
    expect(recalc.previewScheduleRecalc).toHaveBeenLastCalledWith({ dates: [`${NEXT}-01-01`], services: services6 });
    fireEvent.click(within(region).getByRole("button", { name: "2건 다시 계산" }));
    await within(region).findByText("근무 2건을 다시 계산했습니다.");
    expect(recalc.applyScheduleRecalc).toHaveBeenCalledWith({ dates: [`${NEXT}-01-01`], services: services6 });

    // 지난 달 날짜를 넣으면 대상이 바뀌어 다시 센다.
    fireEvent.click(within(region).getByRole("checkbox", { name: /지난 달 날짜 1일도 다시 계산/ }));
    fireEvent.click(within(region).getByRole("button", { name: "영향 받는 근무 세기" }));
    await waitFor(() => expect(recalc.previewScheduleRecalc).toHaveBeenLastCalledWith({
      dates: [`${YEAR - 1}-12-25`, `${NEXT}-01-01`], services: services6,
    }));
    fireEvent.click(within(region).getByRole("button", { name: "닫기" }));
    expect(screen.queryByRole("region", { name: RECALC_LABEL })).toBeNull();
  });
});
