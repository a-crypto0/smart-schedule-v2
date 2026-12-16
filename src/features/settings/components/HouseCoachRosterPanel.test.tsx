// src/features/settings/components/HouseCoachRosterPanel.test.tsx
// @vitest-environment jsdom
// 근무표 칸 지정(셀 메뉴에서 근무 코드 한 번 누르기)도 휴게 0분을 키째 0으로 보내야 한다(A6-001).
// 빠지면 서버가 키 없는 문서로 저장하고 급여가 레거시 기본값 60분을 공제한다.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HouseCoachConfig, HouseCoachShift, Worker } from "@/types";

const coach: Worker = {
  id: "coach-1", name: "김코치", role: "coach", roles: ["coach"], isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
};

const config: HouseCoachConfig = {
  presets: [
    { code: "D0", startTime: "09:00", endTime: "13:00", isOvernightEnd: false, breakMinutes: 0, nightBreakMinutes: 0 },
  ],
  coachParams: {},
};

const services = vi.hoisted(() => ({
  saveHouseCoachShiftsBatch: vi.fn(async (_items: unknown[]) => {}),
  saveHouseCoachShift: vi.fn(async () => {}),
  deleteHouseCoachShift: vi.fn(async () => {}),
  saveHouseCoachConfig: vi.fn(async () => {}),
  subscribeHouseCoachConfig: vi.fn(),
  subscribeHouseCoachPayroll: (cb: (payroll: null) => void) => { cb(null); return () => {}; },
  subscribeHouseCoachShiftsByMonth: vi.fn(),
  fetchHouseCoachShiftsForCoaches: vi.fn(async () => []),
}));

const directory = vi.hoisted(() => ({ workers: null as Worker[] | null }));

vi.mock("@/services/house-coach.service", () => services);
vi.mock("@/services/worker-directory.service", () => ({
  subscribeWorkers: (cb: (workers: Worker[]) => void) => { cb(directory.workers ?? [coach]); return () => {}; },
}));
vi.mock("@/services/holiday.service", () => ({
  buildHolidaySet: (holidays: Array<{ date: string }>) => new Set(holidays.map((h) => h.date)),
  subscribeHolidaysByYear: (_year: number, cb: (holidays: unknown[]) => void) => { cb([]); return () => {}; },
}));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { uid: "admin-1", role: "admin", roles: ["admin"] } }),
}));
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));

import toast from "react-hot-toast";
import { HouseCoachRosterPanel } from "./HouseCoachRosterPanel";

beforeEach(() => {
  vi.clearAllMocks();
  directory.workers = null;
  services.subscribeHouseCoachConfig.mockImplementation((cb: (value: HouseCoachConfig) => void) => {
    cb(config);
    return () => {};
  });
  services.subscribeHouseCoachShiftsByMonth.mockImplementation(
    (_year: number, _month: number, cb: (shifts: unknown[]) => void) => { cb([]); return () => {}; },
  );
});

describe("HouseCoachRosterPanel 칸 지정 휴게 0분", () => {
  it("휴게 0분 근무 코드를 칸에 지정하면 breakMinutes 0을 실어 저장한다", async () => {
    render(<HouseCoachRosterPanel />);
    // 패널은 오늘이 속한 달을 연다.
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;

    fireEvent.click(screen.getByRole("button", { name: `김코치 ${date}` }));
    fireEvent.click(screen.getByRole("button", { name: /^D0/ }));

    await waitFor(() => expect(services.saveHouseCoachShiftsBatch).toHaveBeenCalledTimes(1));
    expect(services.saveHouseCoachShiftsBatch.mock.calls[0][0]).toEqual([
      expect.objectContaining({ coachId: "coach-1", date, shiftCode: "D0", breakMinutes: 0, nightBreakMinutes: 0 }),
    ]);
  });
});

// 칸 메뉴는 바깥 mousedown·바깥 터치로 닫힌다(iPhone 바깥 탭 — 사용자 결정 2026-11-18, 예전에는 터치를 듣지 않았다).
// Esc는 듣지 않는다(A6-072 묶기 전 동작 그대로).
describe("HouseCoachRosterPanel 칸 메뉴 닫기", () => {
  function openCellMenu() {
    render(<HouseCoachRosterPanel />);
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
    fireEvent.click(screen.getByRole("button", { name: `김코치 ${date}` }));
  }
  const menuOpen = () => screen.queryByRole("button", { name: /^D0/ }) !== null;

  it("바깥 mousedown이면 닫히고, 메뉴 안 mousedown이면 그대로다", () => {
    openCellMenu();
    fireEvent.mouseDown(screen.getByRole("button", { name: /^D0/ }));
    expect(menuOpen()).toBe(true);
    fireEvent.mouseDown(document.body);
    expect(menuOpen()).toBe(false);
  });

  it("바깥 touchstart(iPhone 탭)로 닫힌다", () => {
    openCellMenu();
    fireEvent.touchStart(document.body);
    expect(menuOpen()).toBe(false);
  });

  it("메뉴 안 touchstart로는 닫히지 않고, 근무 코드를 탭하면 그대로 저장한다", async () => {
    openCellMenu();
    const preset = screen.getByRole("button", { name: /^D0/ });
    fireEvent.touchStart(preset);
    expect(menuOpen()).toBe(true);
    fireEvent.mouseDown(preset);
    fireEvent.click(preset);
    await waitFor(() => expect(services.saveHouseCoachShiftsBatch).toHaveBeenCalledTimes(1));
  });

  it("문서 Esc로는 닫히지 않는다", () => {
    openCellMenu();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(menuOpen()).toBe(true);
  });
});

// 가져오기·연차 자동배치 창은 서랍 패널(Drawer)이다 — 뒤쪽 어둡게 깐 바탕(PanelBackdrop)·Esc로 닫고, 닫으면 연 단추로 돌아온다(A5-041·A6-043).
describe("HouseCoachRosterPanel 서랍", () => {
  it("가져오기 창은 이름 있는 dialog이고 '근무표 가져오기 닫기' 바탕을 누르면 닫힌다", () => {
    render(<HouseCoachRosterPanel />);
    fireEvent.click(screen.getByRole("button", { name: "가져오기" }));
    expect(screen.getByRole("dialog", { name: "근무표 가져오기" })).toBeTruthy();
    const backdrop = screen.getByRole("button", { name: "근무표 가져오기 닫기" });
    expect(backdrop.className).toContain("fixed inset-0");
    fireEvent.click(backdrop);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("연차 자동배치 창은 Esc로 닫히고 연 단추로 돌아온다", () => {
    render(<HouseCoachRosterPanel />);
    const opener = screen.getByRole("button", { name: "연차 자동배치" });
    opener.focus();
    fireEvent.click(opener);
    const drawer = screen.getByRole("dialog", { name: /^연차 자동배치 —/ });
    expect(document.activeElement).toBe(drawer);
    fireEvent.keyDown(drawer, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});

describe("HouseCoachRosterPanel 달 이동", () => {
  it("달 이동 단추는 'YYYY.MM'을 앞뒤로 옮긴다", () => {
    render(<HouseCoachRosterPanel />);
    const now = new Date();
    const label = (d: Date) => `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}`;
    expect(screen.getByText(label(now))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "다음 달" }));
    expect(screen.getByText(label(new Date(now.getFullYear(), now.getMonth() + 1, 1)))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "이전 달" }));
    fireEvent.click(screen.getByRole("button", { name: "이전 달" }));
    expect(screen.getByText(label(new Date(now.getFullYear(), now.getMonth() - 1, 1)))).toBeTruthy();
  });
});

// 같은 날짜를 여럿이 동시에 저장하면(근무 저장과 같은 날짜 락) 서버가 409 `schedule-busy`를 준다(사용자 결정 2026-11-18) —
// 칸 지정은 잠시 후 다시 시도하라고 알리고 자동으로 다시 보내지 않는다.
describe("HouseCoachRosterPanel 저장이 몰렸을 때(schedule-busy) — 수동 재시도", () => {
  it("칸 지정이 몰리면 다시 시도하라는 안내를 한 번 띄우고 다시 보내지 않는다", async () => {
    services.saveHouseCoachShiftsBatch.mockRejectedValueOnce(new Error("schedule-busy"));
    render(<HouseCoachRosterPanel />);
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;

    fireEvent.click(screen.getByRole("button", { name: `김코치 ${date}` }));
    fireEvent.click(screen.getByRole("button", { name: /^D0/ }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(
      "같은 날짜를 다른 사람이 동시에 저장하고 있어 이번 저장이 반영되지 않았습니다. 잠시 후 다시 시도해 주세요.",
    ));
    expect(services.saveHouseCoachShiftsBatch).toHaveBeenCalledTimes(1);
  });
});

// 연차 자동배치는 근무표가 넘긴 이번 달 근무·설정으로 계획하고, 원래 근무 삭제를 연차·대체 저장과 **한 요청**(deleteIds)으로 보낸다
// (A2-003 — 따로 보내면 저장이 거부될 때 삭제만 남는다). 근무표를 훅·그리드로 나누기 전에 근무표에서 연 실제 창으로 고정한다.
describe("HouseCoachRosterPanel → 연차 자동배치 적용 (deleteIds 한 요청)", () => {
  const coachB: Worker = { ...coach, id: "coach-2", name: "이코치" };
  const leaveShift: HouseCoachShift = {
    id: "k1002", coachId: "coach-1", coachName: "김코치", date: "2026-10-02", startTime: "09:00", endTime: "14:00",
    isOvernightEnd: false, breakMinutes: 0, nightBreakMinutes: 0, note: "", createdBy: "u", updatedBy: "u", createdAt: "", updatedAt: "",
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 9, 15));
    directory.workers = [coach, coachB];
    services.subscribeHouseCoachConfig.mockImplementation((cb: (value: HouseCoachConfig) => void) => {
      cb({
        ...config,
        coachParams: {
          "coach-1": { dailyContractHours: 8, weeklyRestEligible: true, teamId: "T1" },
          "coach-2": { dailyContractHours: 8, weeklyRestEligible: true, teamId: "T1" },
        },
      });
      return () => {};
    });
    services.subscribeHouseCoachShiftsByMonth.mockImplementation(
      (_year: number, _month: number, cb: (shifts: unknown[]) => void) => { cb([leaveShift]); return () => {}; },
    );
  });
  afterEach(() => vi.useRealTimers());

  it("연차 낸 코치의 원래 근무는 저장과 같은 요청의 deleteIds로만 지운다", async () => {
    render(<HouseCoachRosterPanel />);
    fireEvent.click(screen.getByRole("button", { name: "연차 자동배치" }));
    fireEvent.change(screen.getByLabelText("연차 코치"), { target: { value: "coach-1" } });
    fireEvent.change(screen.getByLabelText("연차 날짜"), { target: { value: "2026-10-02" } });
    fireEvent.click(screen.getByRole("button", { name: "연차 추가" }));
    const apply = screen.getByRole("button", { name: "적용" }) as HTMLButtonElement;
    await waitFor(() => expect(apply.disabled).toBe(false));

    fireEvent.click(apply);

    await waitFor(() => expect(services.saveHouseCoachShiftsBatch).toHaveBeenCalledTimes(1));
    const [items, options] = services.saveHouseCoachShiftsBatch.mock.calls[0] as unknown as [HouseCoachShift[], unknown];
    expect(options).toEqual({ deleteIds: ["k1002"] });
    expect(items.map((item) => [item.coachId, item.date, item.dayType ?? "work", item.createdBy])).toEqual([
      ["coach-1", "2026-10-02", "annualLeave", "admin-1"],
      ["coach-2", "2026-10-02", "work", "admin-1"],
    ]);
    expect(services.deleteHouseCoachShift).not.toHaveBeenCalled();
  });
});
