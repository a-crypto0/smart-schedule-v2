// @vitest-environment jsdom
// src/features/settings/components/CoachAutoRosterPanel.test.tsx
// 연차 자동배치 화면이 저장(서버)과 같은 판정을 하는지 고정한다(A2-003).
//  ① 달 경계 주는 앞뒤 달 근무까지 읽어 주 52시간을 판정한다 — 이번 달만 보면 계획은 통과하고 저장은 거부된다.
//  ② 적용은 삭제·저장을 한 요청으로 보낸다 — 거부되면 원래 근무가 그대로 남아야 한다(예전엔 삭제만 남았다).
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HouseCoachConfig, HouseCoachShift, Worker } from "@/types";

const mocks = vi.hoisted(() => ({
  fetchAdjacent: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/services/house-coach.service", () => ({
  fetchHouseCoachShiftsForCoaches: mocks.fetchAdjacent,
  saveHouseCoachShiftsBatch: mocks.save,
  deleteHouseCoachShift: mocks.remove,
}));
vi.mock("react-hot-toast", () => ({ default: { success: mocks.success, error: mocks.error } }));

import { CoachAutoRosterPanel } from "./CoachAutoRosterPanel";

const coaches = [
  { id: "A", name: "코치A", role: "coach", roles: ["coach"], isActive: true, createdAt: "" },
  { id: "B", name: "코치B", role: "coach", roles: ["coach"], isActive: true, createdAt: "" },
] as Worker[];

const config: HouseCoachConfig = {
  presets: [],
  coachParams: {
    A: { dailyContractHours: 8, weeklyRestEligible: true, teamId: "T1" },
    B: { dailyContractHours: 8, weeklyRestEligible: true, teamId: "T1" },
  },
};

const base = { note: "", createdBy: "u", updatedBy: "u", createdAt: "", updatedAt: "" };
// 08:00~21:00 휴게 60분 = 12시간
const d12 = (id: string, coachId: string, date: string): HouseCoachShift => ({
  id, coachId, coachName: coachId, date, startTime: "08:00", endTime: "21:00",
  isOvernightEnd: false, breakMinutes: 60, nightBreakMinutes: 0, ...base,
});
// A의 10/2 근무 5시간 — 연차로 비게 될 근무
const aOct2: HouseCoachShift = {
  id: "a1002", coachId: "A", coachName: "코치A", date: "2026-10-02", startTime: "09:00", endTime: "14:00",
  isOvernightEnd: false, breakMinutes: 0, nightBreakMinutes: 0, ...base,
};
// 9월 말(전월) B 근무 36시간 — 이번 달 구독에는 없다
const bSeptember = ["2026-09-28", "2026-09-29", "2026-09-30"].map((date) => d12(`b${date}`, "B", date));

function panel() {
  const onClose = vi.fn();
  render(
    <CoachAutoRosterPanel
      coaches={coaches}
      config={config}
      shifts={[aOct2, d12("b1001", "B", "2026-10-01")]}
      holidaySet={new Set()}
      year={2026}
      month={10}
      userUid="admin-1"
      onClose={onClose}
    />,
  );
  return { onClose };
}

function addLeave(date: string) {
  fireEvent.change(screen.getByLabelText("연차 코치"), { target: { value: "A" } });
  fireEvent.change(screen.getByLabelText("연차 날짜"), { target: { value: date } });
  fireEvent.click(screen.getByRole("button", { name: "연차 추가" }));
}

const applyButton = () => screen.getByRole("button", { name: "적용" }) as HTMLButtonElement;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.save.mockResolvedValue(undefined);
  mocks.remove.mockResolvedValue(undefined);
});

describe("연차 자동배치 — 달 경계 주 (A2-003)", () => {
  it("전월 말 근무까지 읽어, 같은 주 52시간을 넘는 대체는 배정하지 않고 빈칸으로 남긴다", async () => {
    mocks.fetchAdjacent.mockImplementation(async (_ids: string[], from: string, to: string) =>
      bSeptember.filter((shift) => shift.date >= from && shift.date <= to));
    panel();

    // 서버와 같은 범위: 10/1(목)이 속한 주의 월요일 ~ 전날, 10/31(토) 다음 날 ~ 그 주 일요일
    await waitFor(() => expect(mocks.fetchAdjacent).toHaveBeenCalledTimes(2));
    expect(mocks.fetchAdjacent.mock.calls.map(([ids, from, to]) => [ids, from, to])).toEqual([
      [["A", "B"], "2026-09-28", "2026-09-30"],
      [["A", "B"], "2026-11-01", "2026-11-01"],
    ]);
    await waitFor(() => expect(applyButton().disabled).toBe(true)); // 연차를 아직 고르지 않음

    addLeave("2026-10-02");

    // B는 9/28~10/1에 48시간 — 5시간을 더하면 53시간이라 서버가 거부한다. 계획도 같아야 한다.
    expect(await screen.findByText(/대체자 없음\(빈칸\) 1건/)).toBeTruthy();
    expect(screen.queryByText(/대체 배정 \d+건/)).toBeNull();
  });

  it("앞뒤 달 근무를 불러오지 못하면 판정이 저장과 다를 수 있어 적용을 막는다", async () => {
    mocks.fetchAdjacent.mockRejectedValue(new Error("offline"));
    panel();
    addLeave("2026-10-02");

    expect((await screen.findByRole("alert")).textContent).toContain("앞뒤 달 근무를 불러오지 못해");
    expect(applyButton().disabled).toBe(true);
    fireEvent.click(applyButton());
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });
});

describe("연차 자동배치 — 적용의 원자성 (A2-003)", () => {
  beforeEach(() => {
    mocks.fetchAdjacent.mockResolvedValue([]);
  });

  it("원래 근무 삭제를 따로 보내지 않고 연차 표시·대체 저장과 한 요청으로 보낸다", async () => {
    const { onClose } = panel();
    addLeave("2026-10-02");
    expect(await screen.findByText(/대체 배정 1건/)).toBeTruthy();
    await waitFor(() => expect(applyButton().disabled).toBe(false));

    fireEvent.click(applyButton());

    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    const [items, options] = mocks.save.mock.calls[0];
    expect(options).toEqual({ deleteIds: ["a1002"] });
    expect(items.map((item: HouseCoachShift) => [item.coachId, item.dayType ?? "work", item.createdBy])).toEqual([
      ["A", "annualLeave", "admin-1"],
      ["B", "work", "admin-1"],
    ]);
    expect(mocks.remove).not.toHaveBeenCalled();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("저장이 거부되면 삭제도 일어나지 않고, 근무표가 그대로라고 알린다", async () => {
    mocks.save.mockRejectedValue(new Error("coach-weekly-hour-limit-exceeded"));
    const { onClose } = panel();
    addLeave("2026-10-02");
    await waitFor(() => expect(applyButton().disabled).toBe(false));

    fireEvent.click(applyButton());

    await waitFor(() => expect(mocks.error).toHaveBeenCalledTimes(1));
    expect(mocks.error.mock.calls[0][0]).toContain("근무표는 바뀌지 않았습니다");
    // 코드 대신 이유를 알린다 — 예전에는 "(coach-weekly-hour-limit-exceeded)"가 그대로 보였다(A2-042).
    expect(mocks.error.mock.calls[0][0]).toContain("52시간");
    expect(mocks.error.mock.calls[0][0]).not.toContain("coach-weekly-hour-limit-exceeded");
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});

// 같은 날짜를 여럿이 동시에 저장하면(근무 저장과 같은 날짜 락) 서버가 409 `schedule-busy`를 준다(사용자 결정 2026-11-18).
// 한 트랜잭션이라 아무것도 바뀌지 않았으니 다시 시도하라고 알리고, 자동으로 다시 보내지 않는다.
describe("연차 자동배치 — 저장이 몰렸을 때(schedule-busy) 수동 재시도", () => {
  beforeEach(() => {
    mocks.fetchAdjacent.mockResolvedValue([]);
  });

  it("잠시 후 다시 시도하라고 알리고 창을 닫지 않는다 — 다시 누르면 같은 요청을 보낸다", async () => {
    mocks.save.mockRejectedValueOnce(new Error("schedule-busy"));
    const { onClose } = panel();
    addLeave("2026-10-02");
    await waitFor(() => expect(applyButton().disabled).toBe(false));

    fireEvent.click(applyButton());

    await waitFor(() => expect(mocks.error).toHaveBeenCalledTimes(1));
    expect(mocks.error.mock.calls[0][0]).toBe(
      "같은 날짜를 다른 사람이 동시에 저장하고 있어 이번 저장이 반영되지 않았습니다. 잠시 후 다시 시도해 주세요. 근무표는 바뀌지 않았습니다.",
    );
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    await waitFor(() => expect(applyButton().disabled).toBe(false));
    fireEvent.click(applyButton());
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(mocks.save.mock.calls[1]).toEqual(mocks.save.mock.calls[0]);
  });
});
