// @vitest-environment jsdom
// src/features/coach/HouseCoachModal.test.tsx
// 주거코치 근무 창의 휴게 0분(A6-001). 서버는 문서를 통째로 바꾸고 급여는 휴게 키가 없으면
// 레거시 기본값 60분을 공제한다 — 그래서 창이 0을 빼고 보내면 "휴게 없음"이 60분 공제가 되고,
// 다시 열면 60으로 보여 화면으로는 고칠 수도 없었다. 0이 키째 실려 가는지를 고정한다.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CoachModalState, HouseCoachConfig, HouseCoachShift, Worker } from "@/types";

const services = vi.hoisted(() => ({
  saveHouseCoachShift: vi.fn(async () => {}),
  deleteHouseCoachShift: vi.fn(async () => {}),
}));

vi.mock("@/services/house-coach.service", () => services);
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { uid: "admin-1", role: "admin", roles: ["admin"] } }),
}));
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));

import { HouseCoachModal } from "./HouseCoachModal";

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

function existingShift(overrides: Partial<HouseCoachShift>): HouseCoachShift {
  return {
    id: "shift-1", coachId: "coach-1", coachName: "김코치", date: "2026-07-02",
    startTime: "09:00", endTime: "13:00", isOvernightEnd: false,
    note: "", createdBy: "admin-1", updatedBy: "admin-1",
    createdAt: "2026-07-01T00:00:00.000Z", updatedAt: "2026-07-01T00:00:00.000Z",
    ...overrides,
  };
}

function renderModal(state: CoachModalState) {
  return render(<HouseCoachModal state={state} coaches={[coach]} config={config} onClose={() => {}} />);
}

const createState: CoachModalState = { isOpen: true, mode: "create", date: "2026-07-02", data: null };
const savedPayload = () => (services.saveHouseCoachShift.mock.calls.at(-1) as unknown[] | undefined)?.[0];

beforeEach(() => {
  vi.clearAllMocks();
});

describe("HouseCoachModal 휴게 0분", () => {
  it("직접 입력한 휴게 0분을 키째 0으로 보낸다", async () => {
    renderModal(createState);
    fireEvent.change(screen.getByLabelText("주거코치"), { target: { value: "coach-1" } });
    fireEvent.change(screen.getByLabelText("휴게시간"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() => expect(services.saveHouseCoachShift).toHaveBeenCalledTimes(1));
    expect(savedPayload()).toMatchObject({ coachId: "coach-1", breakMinutes: 0, nightBreakMinutes: 0 });
  });

  it("휴게 0분 근무 코드를 고르면 0을 보낸다", async () => {
    renderModal(createState);
    fireEvent.change(screen.getByLabelText("주거코치"), { target: { value: "coach-1" } });
    fireEvent.change(screen.getByLabelText("근무 코드"), { target: { value: "D0" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() => expect(services.saveHouseCoachShift).toHaveBeenCalledTimes(1));
    expect(savedPayload()).toMatchObject({ shiftCode: "D0", breakMinutes: 0 });
  });

  it("휴게 0분으로 저장된 근무를 다시 열면 0이 보이고, 그대로 저장해도 0이 남는다", async () => {
    const shift = existingShift({ breakMinutes: 0, nightBreakMinutes: 0 });
    renderModal({ isOpen: true, mode: "edit", date: shift.date, data: shift });

    expect(screen.getByLabelText("휴게시간")).toHaveProperty("value", "0");
    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() => expect(services.saveHouseCoachShift).toHaveBeenCalledTimes(1));
    expect(savedPayload()).toMatchObject({ breakMinutes: 0 });
    expect(services.saveHouseCoachShift.mock.calls[0]).toContain("shift-1");
  });

  it("휴게 키가 없는 옛 문서는 급여와 같은 기본값 60분으로 보인다", () => {
    const shift = existingShift({ breakMinutes: undefined, nightBreakMinutes: undefined });
    renderModal({ isOpen: true, mode: "edit", date: shift.date, data: shift });

    expect(screen.getByLabelText("휴게시간")).toHaveProperty("value", "60");
  });
});
