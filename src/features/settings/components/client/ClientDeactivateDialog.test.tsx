// src/features/settings/components/client/ClientDeactivateDialog.test.tsx
// @vitest-environment jsdom
// 대상자 비활성화 확인 창(설계 D4-01) — 내일부터의 건수를 보이고, 기본은 함께 지우기, 정리가 끝나야 대상자를 지운다.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Client } from "@/types";

const mocks = vi.hoisted(() => ({
  count: vi.fn(),
  cleanUp: vi.fn(),
  deleteClient: vi.fn(async (_id: string) => {}),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@/services/client.service", () => ({ deleteClient: mocks.deleteClient }));
// 실제 서비스는 근무·할 일 서비스(Firebase)를 끌어오므로 오류 모양만 같은 것으로 대신한다.
vi.mock("@/services/client-cleanup.service", () => ({
  ClientCleanupError: class extends Error {
    constructor(readonly done: unknown, readonly reason: unknown) { super("client-cleanup-failed"); }
  },
  countClientFollowUps: mocks.count,
  cleanUpClientFollowUps: mocks.cleanUp,
}));
vi.mock("react-hot-toast", () => ({ default: { success: mocks.toastSuccess, error: mocks.toastError } }));

import { ClientDeactivateDialog, describeClientCleanup } from "./ClientDeactivateDialog";
import { ClientCleanupError } from "@/services/client-cleanup.service";

const CLIENT = { id: "c1", name: "홍길동", isActive: true, assignedStaffIds: [], createdAt: "" } as Client;
const NOW = () => new Date(2026, 11, 9, 10, 0);

function renderDialog() {
  const onClose = vi.fn();
  const onDeactivated = vi.fn();
  render(<ClientDeactivateDialog client={CLIENT} onClose={onClose} onDeactivated={onDeactivated} now={NOW} />);
  return { onClose, onDeactivated };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.count.mockResolvedValue({ schedules: 3, todos: 1, activePatterns: 2 });
  mocks.cleanUp.mockResolvedValue({ patternsOff: 2, schedulesDeleted: 3, todosDeleted: 1 });
});

describe("ClientDeactivateDialog", () => {
  it("내일부터의 근무·할 일·켜진 패턴 건수를 보이고, 기본으로 함께 지운 뒤 대상자를 지운다", async () => {
    const { onDeactivated } = renderDialog();
    expect(mocks.count).toHaveBeenCalledWith("c1", "2026-12-10");
    expect(await screen.findByText("3건")).toBeTruthy();
    expect(screen.getByRole("list", { name: "함께 정리할 것" }).textContent)
      .toBe("12월 10일부터의 근무 3건 · 할 일 1건켜진 반복 패턴 2개 — 비활성화하면 끕니다");
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "비활성화" }));
    await waitFor(() => expect(onDeactivated).toHaveBeenCalledTimes(1));
    expect(mocks.cleanUp).toHaveBeenCalledWith("c1", "2026-12-10", {
      removeRecords: true,
      known: { schedules: 3, todos: 1, activePatterns: 2 },
    });
    expect(mocks.deleteClient).toHaveBeenCalledWith("c1");
    expect(mocks.cleanUp.mock.invocationCallOrder[0]).toBeLessThan(mocks.deleteClient.mock.invocationCallOrder[0]);
    expect(mocks.toastSuccess).toHaveBeenCalledWith("비활성화했습니다. 근무 3건·할 일 1건을 지웠고 반복 패턴 2개를 껐습니다.");
  });

  it("함께 지우기를 풀면 판정·급여에 남는다고 알리고 패턴만 끈다", async () => {
    mocks.cleanUp.mockResolvedValue({ patternsOff: 2, schedulesDeleted: 0, todosDeleted: 0 });
    renderDialog();
    await screen.findByText("3건");
    fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.getByText(/겹침 판정·가산·급여에는 계속 들어갑니다/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "비활성화" }));
    await waitFor(() => expect(mocks.deleteClient).toHaveBeenCalledTimes(1));
    expect(mocks.cleanUp.mock.calls[0][2]).toMatchObject({ removeRecords: false });
    expect(mocks.toastSuccess).toHaveBeenCalledWith("비활성화했습니다. 반복 패턴 2개를 껐습니다.");
  });

  it("정리하다 멈추면 대상자를 지우지 않고 한 것까지 알린다", async () => {
    mocks.cleanUp.mockRejectedValue(new (ClientCleanupError as unknown as new (done: unknown, reason: unknown) => Error)(
      { patternsOff: 2, schedulesDeleted: 1, todosDeleted: 0 }, new Error("schedule-busy"),
    ));
    const { onDeactivated } = renderDialog();
    await screen.findByText("3건");
    fireEvent.click(screen.getByRole("button", { name: "비활성화" }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledTimes(1));
    const message = mocks.toastError.mock.calls[0][0] as string;
    expect(message).toMatch(/^정리하다 멈춰 비활성화하지 않았습니다\. 근무 1건을 지웠고 반복 패턴 2개를 껐습니다\. /);
    expect(message).toMatch(/다시 누르면 남은 것만 정리합니다\.$/);
    expect(mocks.deleteClient).not.toHaveBeenCalled();
    expect(onDeactivated).not.toHaveBeenCalled();
    expect((screen.getByRole("button", { name: "비활성화" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("건수를 못 세도 정리할 수 있다 — 건수 없이 보낸다", async () => {
    mocks.count.mockRejectedValue(new Error("permission-denied"));
    renderDialog();
    expect((await screen.findByRole("alert")).textContent).toMatch(/건수를 불러오지 못했습니다/);
    fireEvent.click(screen.getByRole("button", { name: "비활성화" }));
    await waitFor(() => expect(mocks.deleteClient).toHaveBeenCalledTimes(1));
    expect(mocks.cleanUp.mock.calls[0][2]).toEqual({ removeRecords: true, known: null });
  });
});

describe("describeClientCleanup", () => {
  it.each([
    [{ patternsOff: 0, schedulesDeleted: 0, todosDeleted: 0 }, ""],
    [{ patternsOff: 1, schedulesDeleted: 0, todosDeleted: 0 }, "반복 패턴 1개를 껐습니다."],
    [{ patternsOff: 0, schedulesDeleted: 2, todosDeleted: 0 }, "근무 2건을 지웠습니다."],
    [{ patternsOff: 0, schedulesDeleted: 0, todosDeleted: 4 }, "할 일 4건을 지웠습니다."],
    [{ patternsOff: 1, schedulesDeleted: 2, todosDeleted: 4 }, "근무 2건·할 일 4건을 지웠고 반복 패턴 1개를 껐습니다."],
  ])("%j → %s", (done, text) => {
    expect(describeClientCleanup(done)).toBe(text);
  });
});
