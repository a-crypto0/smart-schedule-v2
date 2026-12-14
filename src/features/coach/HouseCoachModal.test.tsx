// src/features/coach/HouseCoachModal.test.tsx
// @vitest-environment jsdom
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

// 주거코치 근무도 근무 저장과 같은 날짜 락을 잡는다 — 같은 날짜를 여럿이 동시에 저장하면 서버가 409 `schedule-busy`를 준다
// (사용자 결정 2026-11-18). 창은 잠시 후 다시 시도하라고 알리고 닫히지 않으며, 자동으로 다시 보내지 않는다.
describe("HouseCoachModal 메모", () => {
  // 주거코치는 교대 근무표라 다른 코치의 근무도 읽는다 — 메모도 함께 보인다는 것을 입력칸이 알린다(설계 D3-06).
  it("메모 입력칸이 주거코치 모두에게 보인다고 알린다", () => {
    renderModal(createState);
    expect(screen.getByLabelText(/^메모 · 주거코치 모두에게 보입니다$/)).toHaveProperty("type", "text");
  });
});

describe("HouseCoachModal 저장이 몰렸을 때(schedule-busy) — 수동 재시도", () => {
  const BUSY = "같은 날짜를 다른 사람이 동시에 저장하고 있어 이번 저장이 반영되지 않았습니다. 잠시 후 다시 시도해 주세요.";

  it("저장 — 창에 안내를 띄우고 닫지 않는다. 한 번만 보내고, 다시 누르면 다시 보낸다", async () => {
    services.saveHouseCoachShift.mockRejectedValueOnce(new Error("schedule-busy"));
    const onClose = vi.fn();
    render(<HouseCoachModal state={createState} coaches={[coach]} config={config} onClose={onClose} />);
    fireEvent.change(screen.getByLabelText("주거코치"), { target: { value: "coach-1" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    expect((await screen.findByRole("alert")).textContent).toBe(BUSY);
    expect(services.saveHouseCoachShift).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(services.saveHouseCoachShift).toHaveBeenCalledTimes(2);
  });

  it("삭제 — 창에 안내를 띄우고 닫지 않는다", async () => {
    services.deleteHouseCoachShift.mockRejectedValueOnce(new Error("schedule-busy"));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const onClose = vi.fn();
    const shift = existingShift({});
    render(<HouseCoachModal state={{ isOpen: true, mode: "edit", date: shift.date, data: shift }} coaches={[coach]} config={config} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "삭제" }));

    expect((await screen.findByRole("alert")).textContent).toBe(BUSY);
    expect(services.deleteHouseCoachShift).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    confirm.mockRestore();
  });
});
