// @vitest-environment jsdom
// src/features/calendar/components/MonthCopyPanel.test.tsx
// 150건을 넘는 지난달 복사는 150건씩 독립 요청으로 나가, 중간 청크가 실패하면 앞 청크만 저장된다(A5-002).
// 이때 ① 몇 건이 저장됐는지 알리고 ② 다시 눌러도 이미 저장된 첫 청크를 또 보내지 않아야 한다
// (예전엔 같은 계획을 다시 보내 첫 청크가 서버 겹침 검사에 걸려 통째로 거부됐다).
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Client, Schedule, ScheduleWriteInput } from "@/types";

const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  fetchSource: vi.fn(),
  fetchValidation: vi.fn(),
  fetchAnnual: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/services/schedule.service", () => ({ saveSchedulesBatch: mocks.save }));
vi.mock("@/services/schedule-queries.service", () => ({
  fetchSchedulesByDateRangeForUser: mocks.fetchSource,
  fetchSchedulesForMonthValidation: mocks.fetchValidation,
  fetchCareCoachAnnualSchedulesForClients: mocks.fetchAnnual,
}));
vi.mock("react-hot-toast", () => ({ default: { success: mocks.success, error: mocks.error } }));

import { MonthCopyPanel } from "./MonthCopyPanel";

const TOTAL = 200;
// 대상자·지원인력이 모두 다른 근무 200건 — 서로 겹치지 않는다. 2026-09-07(첫째 월요일) → 2026-10-05.
const clients = Array.from({ length: TOTAL }, (_, i) => ({ id: `c${i}`, name: `대상자${i}`, assignedStaffIds: [], isActive: true, createdAt: "" })) as Client[];
const source: Schedule[] = clients.map((client, i) => ({
  id: `s${i}`, date: "2026-09-07", clientId: client.id, clientName: client.name, service: "활동지원",
  workerId: `w${i}`, workerName: `지원인력${i}`, startTime: "09:00", endTime: "12:00", hours: 3, note: "",
  createdBy: "u", updatedBy: "u", createdAt: "", updatedAt: "",
}));
const ADMIN = { uid: "admin-1", role: "admin", roles: ["admin"] } as AppUser;

/** 서버 쪽 이번 달 근무 — 저장이 성공한 청크만 들어간다. */
let stored: Schedule[] = [];

beforeEach(() => {
  vi.resetAllMocks();
  stored = [];
  mocks.fetchSource.mockResolvedValue(source);
  mocks.fetchValidation.mockImplementation(async () => [...stored]);
  mocks.fetchAnnual.mockResolvedValue([]);
  // 첫 요청: 첫 청크(150건)만 저장되고 둘째 청크에서 실패. 둘째 요청: 성공.
  mocks.save.mockImplementationOnce(async (items: ScheduleWriteInput[], onProgress?: (done: number, total: number) => void) => {
    stored.push(...items.slice(0, 150).map((item, i) => ({ ...item, id: `saved-${i}`, hours: 3 } as Schedule)));
    onProgress?.(150, items.length);
    throw new Error("schedule-rate-limit-exceeded");
  });
  mocks.save.mockResolvedValue(undefined);
});

function panel() {
  const onClose = vi.fn();
  render(
    <MonthCopyPanel
      year={2026} month={10} holidaySet={new Set()} clients={clients}
      selectedClientIds={clients.map((client) => client.id)} filterWorkers={[]} filterServices={[]}
      user={ADMIN} validationScope={null} onClose={onClose}
    />,
  );
  return { onClose };
}

const copyButton = () => screen.getByRole("button", { name: "복사" }) as HTMLButtonElement;

describe("지난달 복사 — 150건 초과 부분 반영 (A5-002)", () => {
  it("적용 전에 나눠 저장한다고 알린다", async () => {
    panel();
    await waitFor(() => expect(copyButton().disabled).toBe(false));
    expect(screen.getByText(/200건을 150건씩 2번에 나눠 저장합니다/)).toBeTruthy();
  });

  it("둘째 청크가 실패하면 저장된 건수를 알리고, 다시 누르면 첫 청크를 또 보내지 않는다", async () => {
    const { onClose } = panel();
    await waitFor(() => expect(copyButton().disabled).toBe(false));

    fireEvent.click(copyButton());

    await waitFor(() => expect(mocks.error).toHaveBeenCalledTimes(1));
    expect(mocks.error.mock.calls[0][0]).toContain("200건 중 앞 150건은 저장됐고 나머지 50건은 저장되지 않았습니다");
    expect(onClose).not.toHaveBeenCalled();
    // 검증 조회를 다시 돌려 계획을 새로 만든다 — 저장된 150건은 겹침으로 빠진다.
    await waitFor(() => expect(mocks.fetchValidation).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(copyButton().disabled).toBe(false));

    fireEvent.click(copyButton());

    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(2));
    const firstChunkClients = new Set(mocks.save.mock.calls[0][0].slice(0, 150).map((item: ScheduleWriteInput) => item.clientId));
    const retried: ScheduleWriteInput[] = mocks.save.mock.calls[1][0];
    expect(retried).toHaveLength(50);
    expect(retried.filter((item) => firstChunkClients.has(item.clientId))).toEqual([]);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});
