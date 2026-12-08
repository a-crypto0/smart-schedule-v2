// src/features/calendar/components/BulkSchedulePanel.test.tsx
// @vitest-environment jsdom
// 일괄 수정이 서버와 같은 판정으로 계획을 짜는지 — 2인 동시 지원 표시를 실어 보내고(A2-007), 서버가 거부할 근무는
// 이유를 보이며 미리 건너뛴다(3-2). 옛 패널은 짝 근무를 늘 "충돌"로 빼고, 담당 밖 인력을 그대로 보내 배치째 거부됐다.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Client, Schedule, Worker } from "@/types";

const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  fetchValidation: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/services/schedule.service", () => ({ saveSchedulesBatch: mocks.save }));
vi.mock("@/services/schedule-queries.service", () => ({ fetchSchedulesForRangeValidation: mocks.fetchValidation }));
vi.mock("react-hot-toast", () => ({ default: { success: mocks.success, error: mocks.error } }));

import { BulkSchedulePanel } from "./BulkSchedulePanel";

const ADMIN = { uid: "admin-1", role: "admin", roles: ["admin"] } as AppUser;
const clients: Client[] = [{ id: "c1", name: "가나다", assignedStaffIds: ["w1", "w2"], isActive: true, createdAt: "" }];
const workers: Worker[] = [
  { id: "w1", name: "일번", role: "worker", roles: ["worker"], isActive: true, createdAt: "" },
  { id: "w2", name: "이번", role: "worker", roles: ["worker"], isActive: true, createdAt: "" },
  { id: "w3", name: "삼번", role: "worker", roles: ["worker"], isActive: true, createdAt: "" },
];

function shift(over: Partial<Schedule>): Schedule {
  return {
    id: "s1", date: "2026-09-07", clientId: "c1", clientName: "가나다", service: "활동지원",
    workerId: "w1", workerName: "일번", startTime: "09:00", endTime: "12:00", hours: 3, note: "",
    createdBy: "u", updatedBy: "u", createdAt: "", updatedAt: "",
    ...over,
  };
}

const pairA = shift({ id: "pair-a", pairSupport: true });
const pairB = shift({ id: "pair-b", workerId: "w2", workerName: "이번", pairSupport: true });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.fetchValidation.mockResolvedValue([pairA, pairB]);
  mocks.save.mockResolvedValue(undefined);
});

function panel(editTargets: Schedule[]) {
  const onClose = vi.fn();
  render(
    <BulkSchedulePanel
      mode="edit" selectedDates={["2026-09-07"]} editTargets={editTargets} clients={clients} workers={workers}
      holidaySet={new Set()} user={ADMIN} validationScope={null} onClose={onClose}
    />,
  );
  return { onClose };
}

describe("일괄 수정 — 서버와 같은 판정", () => {
  it("2인 동시 지원 짝의 메모를 바꾸면 표시를 실어 저장한다", async () => {
    const { onClose } = panel([pairA]);
    fireEvent.click(screen.getByLabelText("메모"));
    fireEvent.change(screen.getByPlaceholderText("선택사항"), { target: { value: "함께 외출" } });
    const save = await screen.findByRole("button", { name: "1건 저장" });
    fireEvent.click(save);

    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.save.mock.calls[0][0]).toEqual([{
      id: "pair-a", date: "2026-09-07", clientId: "c1", service: "활동지원", workerId: "w1",
      startTime: "09:00", endTime: "12:00", note: "함께 외출", pairSupport: true,
    }]);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("2인 지원이 없는 서비스로 바꾸려 하면 건너뛰고 근무 창에서 바꾸라고 알린다", async () => {
    panel([pairA]);
    fireEvent.click(screen.getByLabelText("서비스"));
    fireEvent.change(screen.getByRole("combobox", { name: "서비스" }), { target: { value: "방문요양" } });

    expect(await screen.findByText("2인 동시 지원 근무라 1건 건너뜀 — 서비스는 근무 창에서 바꾸세요")).toBeTruthy();
    expect((screen.getByRole("button", { name: "0건 저장" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("담당이 아닌 지원인력으로 바꾸려 하면 보내지 않고 이유를 보인다", async () => {
    mocks.fetchValidation.mockResolvedValue([shift({ id: "plain" })]);
    panel([shift({ id: "plain" })]);
    fireEvent.click(screen.getByLabelText("지원인력"));
    fireEvent.change(screen.getByRole("combobox", { name: "지원인력" }), { target: { value: "w3" } });

    expect(await screen.findByText("담당이 아니거나 사용 중지된 지원인력·대상자라 1건 건너뜀")).toBeTruthy();
    expect(mocks.save).not.toHaveBeenCalled();
  });
});
