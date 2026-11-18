// @vitest-environment jsdom
// src/features/settings/components/HouseCoachRosterPanel.behaviour.test.tsx
// 주거코치 근무표(HouseCoachRosterPanel)의 배선 — 무엇을 구독하고, 칸이 무엇을 그리고, 칸 메뉴가 무엇을 저장·삭제·여는가.
// 화면을 데이터 훅(useHouseCoachRoster)·그리드(RosterGrid)·칸 메뉴로 나누기 **전에** 써서 옛 코드에서 통과시킨 특성
// 테스트다(B1 3-E). I/O(인증·구독·서비스·내려받기)만 가짜로 두고, 편집 창·가져오기·자동배치 창은 받은 값만 기록하는 대역이다
// (본문은 각자 테스트가 있다 — 자동배치의 한 요청 삭제(deleteIds)는 HouseCoachRosterPanel.test.tsx가 실제 창으로 고정한다).
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, CoachModalState, Holiday, HouseCoachConfig, HouseCoachShift, Worker } from "@/types";

const mocks = await vi.hoisted(async () => {
  const React = await import("react");
  const props = new Map<string, Record<string, unknown>[]>();
  /** 받은 값을 기록하고 표식만 그리는 대역. */
  const stub = (name: string) => function Stub(p: Record<string, unknown>) {
    props.set(name, [...(props.get(name) ?? []), p]);
    return React.createElement("div", { "data-testid": name });
  };
  return {
    props, stub,
    user: null as AppUser | null,
    workers: [] as Worker[],
    config: null as HouseCoachConfig | null,
    shifts: [] as HouseCoachShift[],
    holidays: [] as Holiday[],
    workerOptions: [] as unknown[],
    shiftSubscriptions: [] as Array<[number, number]>,
    holidaySubscriptions: [] as number[],
    save: vi.fn(async (_items: unknown[]) => {}),
    remove: vi.fn(async (_id: string) => {}),
    download: vi.fn(),
    toastError: vi.fn(),
  };
});

vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: mocks.toastError } }));
vi.mock("@/services/house-coach.service", () => ({
  saveHouseCoachShiftsBatch: mocks.save,
  deleteHouseCoachShift: mocks.remove,
  saveHouseCoachConfig: vi.fn(async () => {}),
  subscribeHouseCoachConfig: (cb: (config: HouseCoachConfig | null) => void) => { cb(mocks.config); return () => {}; },
  subscribeHouseCoachShiftsByMonth: (year: number, month: number, cb: (shifts: HouseCoachShift[]) => void) => {
    mocks.shiftSubscriptions.push([year, month]);
    cb(mocks.shifts);
    return () => {};
  },
}));
vi.mock("@/services/worker-directory.service", () => ({
  subscribeWorkers: (cb: (workers: Worker[]) => void, options: unknown) => {
    mocks.workerOptions.push(options);
    cb(mocks.workers);
    return () => {};
  },
}));
vi.mock("@/services/holiday.service", () => ({
  buildHolidaySet: (holidays: Holiday[]) => new Set(holidays.map((h) => h.date)),
  subscribeHolidaysByYear: (year: number, cb: (holidays: Holiday[]) => void) => {
    mocks.holidaySubscriptions.push(year);
    cb(mocks.holidays);
    return () => {};
  },
}));
vi.mock("@/utils/downloadTextFile", () => ({ downloadTextFile: mocks.download }));
vi.mock("@/features/coach/HouseCoachModal", () => ({ HouseCoachModal: mocks.stub("HouseCoachModal") }));
vi.mock("@/features/settings/components/HouseCoachRosterImportPanel", () => ({
  HouseCoachRosterImportPanel: mocks.stub("HouseCoachRosterImportPanel"),
}));
vi.mock("@/features/settings/components/CoachAutoRosterPanel", () => ({
  CoachAutoRosterPanel: mocks.stub("CoachAutoRosterPanel"),
}));

import { generateHouseCoachRosterTemplate } from "@/domain/shared/csv/houseCoachRoster";
import { HouseCoachRosterPanel } from "./HouseCoachRosterPanel";

const ADMIN = { uid: "admin-1", name: "관리자", role: "admin", roles: ["admin"], isActive: true } as AppUser;
const STAFF = { uid: "staff-1", name: "복지사", role: "staff", roles: ["staff"], isActive: true } as AppUser;

const coach = (id: string, name: string, roles: Worker["roles"]): Worker =>
  ({ id, name, role: roles![0], roles, isActive: true, createdAt: "" } as Worker);
const KIM = coach("c1", "김코치", ["coach"]);
const LEE = coach("c2", "이코치", ["coach", "worker"]);
const PARK = coach("w1", "박지원", ["worker"]);

const N10 = { code: "N10", startTime: "20:00", endTime: "09:00", isOvernightEnd: true, breakMinutes: 180, nightBreakMinutes: 120 };
const D0 = { code: "D0", startTime: "09:00", endTime: "13:00", isOvernightEnd: false, breakMinutes: 0, nightBreakMinutes: 0 };
const CONFIG: HouseCoachConfig = { presets: [N10, D0], coachParams: {} };

const base = { coachName: "김코치", note: "", createdBy: "u", updatedBy: "u", createdAt: "", updatedAt: "", breakMinutes: 0, nightBreakMinutes: 0 };
const shift = (id: string, date: string, extra: Partial<HouseCoachShift> = {}): HouseCoachShift => ({
  id, coachId: "c1", date, startTime: "09:00", endTime: "13:00", isOvernightEnd: false, ...base, ...extra,
});
// 2026년 10월 — 1일 목요일. 3일 토·4일 일·9일 금(공휴일로 둔다).
const SHIFTS: HouseCoachShift[] = [
  shift("s1", "2026-10-01", { shiftCode: "N10", startTime: "20:00", endTime: "09:00", isOvernightEnd: true }),
  shift("s2", "2026-10-09"),
  shift("s3", "2026-10-04", { dayType: "weeklyRest", startTime: "00:00", endTime: "00:00" }),
  shift("s4", "2026-10-05", { dayType: "annualLeave", startTime: "00:00", endTime: "00:00" }),
  shift("s5", "2026-10-06", { dayType: "education", educationMinutes: 90 }),
  shift("s6", "2026-10-07", { dayType: "education" }),
  shift("s7", "2026-10-07", { shiftCode: "D0" }),
];

const lastProps = (name: string) => mocks.props.get(name)?.at(-1);
const cell = (name: string, date: string) => screen.getByRole("button", { name: `${name} ${date}` }) as HTMLButtonElement;
const cellTexts = (name: string, date: string) =>
  Array.from(cell(name, date).querySelectorAll("span")).map((span) => [span.textContent, span.className.split(" ").find((c) => c.startsWith("bg-"))]);
/** 근무표 그리드 — 근무 코드 관리(ConfigEditor)에도 표가 있어 첫 표로 좁힌다. */
const grid = () => within(screen.getAllByRole("table")[0]);
const menuTitle = () => screen.queryByText(/^김코치 · /);
const menu = () => menuTitle()!.parentElement as HTMLElement;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 9, 15));
  mocks.props.clear();
  mocks.user = ADMIN;
  mocks.workers = [KIM, PARK, LEE];
  mocks.config = CONFIG;
  mocks.shifts = SHIFTS;
  mocks.holidays = [{ date: "2026-10-09", name: "한글날" } as Holiday];
  mocks.workerOptions = [];
  mocks.shiftSubscriptions = [];
  mocks.holidaySubscriptions = [];
  mocks.save.mockReset().mockResolvedValue(undefined);
  mocks.remove.mockReset().mockResolvedValue(undefined);
  mocks.download.mockReset();
  mocks.toastError.mockReset();
});
afterEach(() => vi.useRealTimers());

describe("HouseCoachRosterPanel 구독", () => {
  it("이번 달 근무·그 해 공휴일·근무 코드를 구독하고, 인력 목록은 관리자만 users 폴백을 켠다", () => {
    render(<HouseCoachRosterPanel />);
    expect(mocks.shiftSubscriptions).toEqual([[2026, 10]]);
    expect(mocks.holidaySubscriptions).toEqual([2026]);
    expect(mocks.workerOptions).toEqual([{ usersFallback: true }]);
  });

  it("관리자가 아니면 users 폴백 없이 인력 디렉터리만 읽는다", () => {
    mocks.user = STAFF;
    render(<HouseCoachRosterPanel />);
    expect(mocks.workerOptions).toEqual([{ usersFallback: false }]);
  });

  it("달을 옮기면 그 달 근무를 다시 구독하고, 해가 바뀔 때만 공휴일을 다시 구독한다", () => {
    render(<HouseCoachRosterPanel />);
    fireEvent.click(screen.getByRole("button", { name: "다음 달" }));
    fireEvent.click(screen.getByRole("button", { name: "다음 달" }));
    fireEvent.click(screen.getByRole("button", { name: "다음 달" }));
    expect(screen.getByText("2027.01")).toBeTruthy();
    expect(mocks.shiftSubscriptions).toEqual([[2026, 10], [2026, 11], [2026, 12], [2027, 1]]);
    expect(mocks.holidaySubscriptions).toEqual([2026, 2027]);
  });
});

describe("HouseCoachRosterPanel 그리드", () => {
  it("열은 코치 · 그 달 날짜(요일) · 집계이고, 공휴일·일요일은 빨강, 토요일은 파랑이다", () => {
    render(<HouseCoachRosterPanel />);
    const headers = grid().getAllByRole("columnheader");
    expect(headers).toHaveLength(31 + 2);
    expect(headers[0].textContent).toBe("코치");
    expect(headers[1].textContent).toBe("1목");
    expect(headers.at(-1)!.textContent).toBe("집계");
    const colorOf = (day: number) => headers[day].className.match(/text-(red|blue)-600/)?.[1] ?? null;
    expect([colorOf(3), colorOf(4), colorOf(5), colorOf(9)]).toEqual(["blue", "red", null, "red"]);
  });

  it("코치 역할이 있는 사람만 행이 되고(겸직 포함), 행 끝에 근무·주휴·연차 수를 센다(교육은 세지 않는다)", () => {
    render(<HouseCoachRosterPanel />);
    const rows = grid().getAllByRole("row").slice(1);
    expect(rows.map((row) => row.querySelector("td")!.textContent)).toEqual(["김코치", "이코치"]);
    expect(rows.map((row) => row.querySelector("td:last-child")!.textContent)).toEqual([
      "근무 3 · 주휴 1 · 연차 1",
      "근무 0 · 주휴 0 · 연차 0",
    ]);
  });

  it("칸 표시: 근무 코드(없으면 시작 시각), 공휴일 시작은 '공' + 빨강, 주휴·연차·교육 시간", () => {
    render(<HouseCoachRosterPanel />);
    expect(cellTexts("김코치", "2026-10-01")).toEqual([["N10", "bg-purple-100"]]);
    expect(cellTexts("김코치", "2026-10-09")).toEqual([["공09:00", "bg-red-100"]]);
    expect(cellTexts("김코치", "2026-10-04")).toEqual([["주휴", "bg-sky-100"]]);
    expect(cellTexts("김코치", "2026-10-05")).toEqual([["연차", "bg-emerald-100"]]);
    expect(cellTexts("김코치", "2026-10-06")).toEqual([["교육 1.5h", "bg-amber-100"]]);
    // 한 칸에 둘이면 구독 순서대로 쌓는다.
    expect(cellTexts("김코치", "2026-10-07")).toEqual([["교육 0h", "bg-amber-100"], ["D0", "bg-purple-100"]]);
    expect(cellTexts("이코치", "2026-10-01")).toEqual([]);
  });

  it("코치가 없으면 표 전체 너비로 안내한다", () => {
    mocks.workers = [PARK];
    render(<HouseCoachRosterPanel />);
    const empty = grid().getByText("활성 주거코치 계정이 없습니다.");
    expect(empty.getAttribute("colspan")).toBe("33");
  });

  it("근무 코드가 없으면 먼저 등록하라고 안내하고, 있으면 안내하지 않는다", () => {
    mocks.config = { presets: [], coachParams: {} };
    const { unmount } = render(<HouseCoachRosterPanel />);
    expect(screen.getByText(/아직 근무 코드가 없습니다/)).toBeTruthy();
    unmount();
    mocks.config = CONFIG;
    render(<HouseCoachRosterPanel />);
    expect(screen.queryByText(/아직 근무 코드가 없습니다/)).toBeNull();
  });
});

describe("HouseCoachRosterPanel 관리자 전용", () => {
  it("관리자는 양식·가져오기·연차 자동배치와 근무 코드 관리를 본다", () => {
    render(<HouseCoachRosterPanel />);
    for (const name of ["양식", "가져오기", "연차 자동배치"]) expect(screen.getByRole("button", { name })).toBeTruthy();
    expect(screen.getByText("근무 코드 관리")).toBeTruthy();
    expect(cell("김코치", "2026-10-01").disabled).toBe(false);
  });

  it("관리자가 아니면 쓰기 단추·근무 코드 관리가 없고 칸은 눌리지 않는다", () => {
    mocks.user = STAFF;
    render(<HouseCoachRosterPanel />);
    for (const name of ["양식", "가져오기", "연차 자동배치"]) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.queryByText("근무 코드 관리")).toBeNull();
    expect(cell("김코치", "2026-10-01").disabled).toBe(true);
    fireEvent.click(cell("김코치", "2026-10-01"));
    expect(menuTitle()).toBeNull();
  });

  it("양식은 이 달의 코치·날짜로 만든 CSV를 'house_coach_roster_YYYY-MM.csv'로 내려받는다", () => {
    render(<HouseCoachRosterPanel />);
    fireEvent.click(screen.getByRole("button", { name: "양식" }));
    expect(mocks.download).toHaveBeenCalledWith(
      generateHouseCoachRosterTemplate([KIM, LEE], 2026, 10),
      "house_coach_roster_2026-10.csv",
    );
  });

  it("가져오기 창은 코치·근무 코드·이번 달 근무·연월·작성자를 받는다", () => {
    render(<HouseCoachRosterPanel />);
    expect(screen.queryByTestId("HouseCoachRosterImportPanel")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "가져오기" }));
    expect(lastProps("HouseCoachRosterImportPanel")).toEqual(expect.objectContaining({
      coaches: [KIM, LEE], presets: [N10, D0], existingShifts: SHIFTS, year: 2026, month: 10, userUid: "admin-1",
    }));
    act(() => (lastProps("HouseCoachRosterImportPanel")!.onClose as () => void)());
    expect(screen.queryByTestId("HouseCoachRosterImportPanel")).toBeNull();
  });

  it("연차 자동배치 창은 코치·설정·이번 달 근무·공휴일 집합·연월·작성자를 받는다", () => {
    render(<HouseCoachRosterPanel />);
    fireEvent.click(screen.getByRole("button", { name: "연차 자동배치" }));
    const props = lastProps("CoachAutoRosterPanel")!;
    expect(props).toEqual(expect.objectContaining({
      coaches: [KIM, LEE], config: CONFIG, shifts: SHIFTS, year: 2026, month: 10, userUid: "admin-1",
    }));
    expect([...(props.holidaySet as Set<string>)]).toEqual(["2026-10-09"]);
    act(() => (props.onClose as () => void)());
    expect(screen.queryByTestId("CoachAutoRosterPanel")).toBeNull();
  });

  it("편집 창은 처음엔 닫힌 상태로 코치·설정을 받는다", () => {
    render(<HouseCoachRosterPanel />);
    expect(lastProps("HouseCoachModal")).toEqual(expect.objectContaining({
      state: { isOpen: false, mode: "create", date: null, data: null }, coaches: [KIM, LEE], config: CONFIG,
    }));
  });
});

describe("HouseCoachRosterPanel 칸 메뉴", () => {
  function openMenu(date: string, at = { clientX: 10, clientY: 20 }) {
    render(<HouseCoachRosterPanel />);
    fireEvent.click(cell("김코치", date), at);
    return menu();
  }

  it("누른 자리에 뜨되 화면 오른쪽·아래로 넘치지 않게 당긴다", () => {
    const opened = openMenu("2026-10-02", { clientX: 900, clientY: 600 });
    expect(opened.style.position).toBe("fixed");
    expect([opened.style.top, opened.style.left]).toEqual([`${window.innerHeight - 340}px`, `${window.innerWidth - 240}px`]);
    expect(opened.style.zIndex).toBe("100");
  });

  it("제목은 '코치 · M월 d일'이고, 그 칸의 기록을 편집·삭제 줄로, 근무 코드를 시간과 함께 보인다", () => {
    const opened = openMenu("2026-10-07");
    expect(menuTitle()!.textContent).toBe("김코치 · 10월 7일");
    const lines = within(opened).getAllByRole("button", { name: "편집" }).map((button) => button.parentElement!.textContent);
    expect(lines).toEqual(["교육·회의편집삭제", "D0편집삭제"]);
    expect(within(opened).getByRole("button", { name: /^N10/ }).textContent).toBe("N1020:00~09:00(익일)");
    expect(within(opened).getByRole("button", { name: /^D0/ }).textContent).toBe("D009:00~13:00");
  });

  it("근무 코드가 없는 근무 줄은 '시작~종료', 마커 줄은 종류 이름이다", () => {
    render(<HouseCoachRosterPanel />);
    fireEvent.click(cell("김코치", "2026-10-09"));
    expect(within(menu()).getByRole("button", { name: "편집" }).parentElement!.textContent).toBe("09:00~13:00편집삭제");
    fireEvent.mouseDown(document.body);
    fireEvent.click(cell("김코치", "2026-10-04"));
    expect(within(menu()).getByRole("button", { name: "편집" }).parentElement!.textContent).toBe("주휴편집삭제");
  });

  it("빈 칸은 기록 줄 없이 근무 코드·주휴·연차·직접 입력만 보인다", () => {
    const opened = openMenu("2026-10-02");
    expect(within(opened).queryByRole("button", { name: "편집" })).toBeNull();
    expect(within(opened).getAllByRole("button").map((b) => b.textContent)).toEqual([
      "N1020:00~09:00(익일)", "D009:00~13:00", "주휴", "연차", "직접 입력·교육…",
    ]);
  });

  it("근무 코드를 누르면 그 코드의 시간·휴게를 그대로 실어 한 건 저장하고 메뉴를 닫는다", async () => {
    const opened = openMenu("2026-10-02");
    fireEvent.click(within(opened).getByRole("button", { name: /^N10/ }));
    await waitFor(() => expect(menuTitle()).toBeNull());
    expect(mocks.save.mock.calls).toEqual([[[{
      coachId: "c1", coachName: "김코치", date: "2026-10-02",
      startTime: "20:00", endTime: "09:00", isOvernightEnd: true, shiftCode: "N10", breakMinutes: 180, nightBreakMinutes: 120,
      note: "", createdBy: "admin-1", updatedBy: "admin-1",
    }]]]);
  });

  it.each([
    ["주휴", "weeklyRest"],
    ["연차", "annualLeave"],
  ] as const)("%s를 누르면 00:00~00:00 마커 한 건을 저장한다", async (label, dayType) => {
    const opened = openMenu("2026-10-02");
    fireEvent.click(within(opened).getByRole("button", { name: label }));
    await waitFor(() => expect(menuTitle()).toBeNull());
    expect(mocks.save.mock.calls).toEqual([[[{
      coachId: "c1", coachName: "김코치", date: "2026-10-02", dayType,
      startTime: "00:00", endTime: "00:00", isOvernightEnd: false, note: "", createdBy: "admin-1", updatedBy: "admin-1",
    }]]]);
  });

  it("저장하는 동안 메뉴 단추가 잠기고, 다른 코드를 눌러도 두 번째 요청을 보내지 않는다", async () => {
    let finish!: () => void;
    mocks.save.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    const opened = openMenu("2026-10-02");
    fireEvent.click(within(opened).getByRole("button", { name: /^N10/ }));
    const d0 = within(opened).getByRole("button", { name: /^D0/ }) as HTMLButtonElement;
    expect(d0.disabled).toBe(true);
    expect((within(opened).getByRole("button", { name: "주휴" }) as HTMLButtonElement).disabled).toBe(true);
    // '직접 입력·교육…'은 저장과 무관해 잠기지 않는다.
    expect((within(opened).getByRole("button", { name: "직접 입력·교육…" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(d0);
    expect(mocks.save).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(menuTitle()).toBeNull();
  });

  it("저장이 거부되면 오류 문구를 띄우고 메뉴를 닫는다 — 모르는 코드는 기본 문구에 코드를 붙인다", async () => {
    mocks.save.mockRejectedValueOnce(new Error("house-coach-day-conflict")).mockRejectedValueOnce(new Error("boom"));
    const opened = openMenu("2026-10-02");
    fireEvent.click(within(opened).getByRole("button", { name: "주휴" }));
    await waitFor(() => expect(menuTitle()).toBeNull());
    fireEvent.click(cell("김코치", "2026-10-02"));
    fireEvent.click(within(menu()).getByRole("button", { name: /^D0/ }));
    await waitFor(() => expect(menuTitle()).toBeNull());
    expect(mocks.toastError.mock.calls).toEqual([
      ["해당 날짜의 기록과 충돌합니다(주휴·연차 날에는 근무를 배정할 수 없고, 하루에 마커는 1개만 가능합니다)."],
      ["저장 중 오류가 발생했습니다. (boom)"],
    ]);
  });

  it("삭제는 그 기록 id 하나를 지우고 메뉴를 닫는다", async () => {
    const opened = openMenu("2026-10-07");
    fireEvent.click(within(opened).getAllByRole("button", { name: "삭제" })[1]);
    await waitFor(() => expect(menuTitle()).toBeNull());
    expect(mocks.remove.mock.calls).toEqual([["s7"]]);
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("삭제가 몰리면(schedule-busy) 다시 시도하라고 알리고 다시 보내지 않는다", async () => {
    mocks.remove.mockRejectedValueOnce(new Error("schedule-busy"));
    const opened = openMenu("2026-10-01");
    fireEvent.click(within(opened).getByRole("button", { name: "삭제" }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith(
      "같은 날짜를 다른 사람이 동시에 저장하고 있어 이번 저장이 반영되지 않았습니다. 잠시 후 다시 시도해 주세요.",
    ));
    expect(mocks.remove).toHaveBeenCalledTimes(1);
    expect(menuTitle()).toBeNull();
  });

  it("모르는 삭제 오류는 '삭제 중 오류가 발생했습니다.'에 코드를 붙인다", async () => {
    mocks.remove.mockRejectedValueOnce(new Error("boom"));
    const opened = openMenu("2026-10-01");
    fireEvent.click(within(opened).getByRole("button", { name: "삭제" }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("삭제 중 오류가 발생했습니다. (boom)"));
  });

  it("편집은 그 기록으로 편집 창을 열고 메뉴를 닫는다 — 창을 닫으면 열림만 끈다", () => {
    const opened = openMenu("2026-10-01");
    fireEvent.click(within(opened).getByRole("button", { name: "편집" }));
    expect(menuTitle()).toBeNull();
    const state = lastProps("HouseCoachModal")!.state as CoachModalState;
    expect(state).toEqual({ isOpen: true, mode: "edit", date: "2026-10-01", data: SHIFTS[0] });
    act(() => (lastProps("HouseCoachModal")!.onClose as () => void)());
    expect(lastProps("HouseCoachModal")!.state).toEqual({ isOpen: false, mode: "edit", date: "2026-10-01", data: SHIFTS[0] });
  });

  it("'직접 입력·교육…'은 그 날짜로 새 기록 창을 열고 메뉴를 닫는다", () => {
    const opened = openMenu("2026-10-02");
    fireEvent.click(within(opened).getByRole("button", { name: "직접 입력·교육…" }));
    expect(menuTitle()).toBeNull();
    expect(lastProps("HouseCoachModal")!.state).toEqual({ isOpen: true, mode: "create", date: "2026-10-02", data: null });
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("다른 칸을 누르면 메뉴가 그 칸으로 옮겨 가고, 달을 옮기면 닫힌다", () => {
    openMenu("2026-10-02");
    fireEvent.click(cell("이코치", "2026-10-03"));
    expect(screen.getByText("이코치 · 10월 3일")).toBeTruthy();
    expect(menuTitle()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "이전 달" }));
    expect(screen.queryByText(/^이코치 · /)).toBeNull();
  });
});
