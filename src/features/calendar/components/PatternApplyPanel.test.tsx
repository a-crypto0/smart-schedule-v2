// src/features/calendar/components/PatternApplyPanel.test.tsx
// @vitest-environment jsdom
// 150건을 넘는 패턴 적용이 중간 청크에서 실패하면 앞 청크만 저장된다(A5-002).
// 몇 건이 저장됐는지 알리고, 다시 누르면 이미 저장된 근무를 또 보내지 않아야 한다.
// 이월 이력을 받는 중이거나 받지 못했으면 적용을 막는다(A3-004·설계 D6-05).
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Client, Pattern, Schedule, ScheduleWriteInput } from "@/types";

const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  fetchValidation: vi.fn(),
  fetchAnnual: vi.fn(),
  prices: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/services/schedule.service", () => ({ saveSchedulesBatch: mocks.save }));
vi.mock("@/services/schedule-queries.service", () => ({
  fetchSchedulesForMonthValidation: mocks.fetchValidation,
  fetchCareCoachAnnualSchedulesForClients: mocks.fetchAnnual,
}));
vi.mock("@/services/unit-price.service", () => ({ fetchUnitPricesByYear: mocks.prices }));
vi.mock("react-hot-toast", () => ({ default: { success: mocks.success, error: mocks.error } }));

import { PatternApplyPanel } from "./PatternApplyPanel";

// 대상자·지원인력이 모두 다른 평일 반복 패턴 8개 — 2026년 10월 평일 22일 × 8 = 176건(150건 초과).
const PATTERN_COUNT = 8;
const clients = Array.from({ length: PATTERN_COUNT }, (_, i) => ({
  id: `c${i}`, name: `대상자${i}`, assignedStaffIds: [], isActive: true, createdAt: "",
})) as Client[];
const patterns: Pattern[] = clients.map((client, i) => ({
  id: `p${i}`, clientId: client.id, clientName: client.name, dayOfWeek: [1, 2, 3, 4, 5], service: "주간활동",
  workerId: `w${i}`, workerName: `지원인력${i}`, startTime: "09:00", endTime: "12:00", skipHolidays: false,
  holidayPolicy: "include", note: "", isActive: true, createdAt: "", updatedAt: "",
}));
const ADMIN = { uid: "admin-1", role: "admin", roles: ["admin"] } as AppUser;

/** 서버 쪽 이번 달 근무 — 저장이 성공한 청크만 들어간다. */
let stored: Schedule[] = [];

beforeEach(() => {
  vi.resetAllMocks();
  stored = [];
  mocks.fetchValidation.mockImplementation(async () => [...stored]);
  mocks.fetchAnnual.mockResolvedValue([]);
  mocks.prices.mockResolvedValue([]);
  mocks.save.mockImplementationOnce(async (items: ScheduleWriteInput[], onProgress?: (done: number, total: number) => void) => {
    stored.push(...items.slice(0, 150).map((item, i) => ({ ...item, id: `saved-${i}`, hours: 3 } as Schedule)));
    onProgress?.(150, items.length);
    throw new Error("schedule-rate-limit-exceeded");
  });
  mocks.save.mockResolvedValue(undefined);
});

function panel({ historicalLoading = false, historicalLoadFailed = false }: { historicalLoading?: boolean; historicalLoadFailed?: boolean } = {}) {
  const onClose = vi.fn();
  render(
    <PatternApplyPanel
      patterns={patterns} holidaySet={new Set()} year={2026} month={10} existingSchedules={[]}
      clients={clients} user={ADMIN} validationScope={null}
      historicalSchedules={[]} historicalLoadFailed={historicalLoadFailed} historicalLoading={historicalLoading}
      holidays={[]} onClose={onClose}
    />,
  );
  return { onClose };
}

const applyButton = () => screen.getByRole("button", { name: "적용" }) as HTMLButtonElement;
const key = (item: { clientId: string; date: string }) => `${item.clientId}|${item.date}`;

describe("패턴 적용 — 150건 초과 부분 반영 (A5-002)", () => {
  it("둘째 청크가 실패하면 저장된 건수를 알리고, 다시 누르면 저장된 근무를 또 보내지 않는다", async () => {
    const { onClose } = panel();
    await waitFor(() => expect(applyButton().disabled).toBe(false));
    expect(screen.getByText(/176건을 150건씩 2번에 나눠 저장합니다/)).toBeTruthy();

    fireEvent.click(applyButton());

    await waitFor(() => expect(mocks.error).toHaveBeenCalledTimes(1));
    expect(mocks.error.mock.calls[0][0]).toContain("176건 중 먼저 보낸 150건은 저장됐고 나머지 26건은 저장되지 않았습니다");
    expect(onClose).not.toHaveBeenCalled();
    await waitFor(() => expect(mocks.fetchValidation).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(applyButton().disabled).toBe(false));

    fireEvent.click(applyButton());

    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(2));
    // 보내는 순서를 고르는 셈에 대상 월 검증 조회(다시 받은 것 — 저장된 150건 포함)를 넘긴다(B4-001).
    expect(mocks.save.mock.calls[0][2]).toEqual([]);
    expect(mocks.save.mock.calls[1][2]).toHaveLength(150);
    const firstChunk = new Set(mocks.save.mock.calls[0][0].slice(0, 150).map(key));
    const retried: ScheduleWriteInput[] = mocks.save.mock.calls[1][0];
    expect(retried).toHaveLength(26);
    expect(retried.filter((item) => firstChunk.has(key(item)))).toEqual([]);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});

describe("패턴 적용 — 이월 이력을 받는 중 (A3-004)", () => {
  it("서버가 이월 요약을 다시 집계하는 동안은 적용을 막는다 — 빈 이력의 부푼 배정으로 판정하지 않게", async () => {
    panel({ historicalLoading: true });
    await waitFor(() => expect(mocks.fetchValidation).toHaveBeenCalled());
    const button = await screen.findByRole("button", { name: /지난 사용량 불러오는 중/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(mocks.save).not.toHaveBeenCalled();
  });
});

describe("패턴 적용 — 쓰기 계약 (A5-053)", () => {
  it("서버 쓰기 계약 필드만 보낸다 — 이름·시간·가산·작성자 없이", async () => {
    mocks.save.mockReset();
    mocks.save.mockResolvedValue(undefined);
    panel();
    await waitFor(() => expect(applyButton().disabled).toBe(false));

    fireEvent.click(applyButton());

    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    const items: ScheduleWriteInput[] = mocks.save.mock.calls[0][0];
    expect(items[0]).toEqual({
      date: "2026-10-01", clientId: "c0", service: "주간활동", workerId: "w0", startTime: "09:00", endTime: "12:00", note: "",
    });
    expect(new Set(items.flatMap((item) => Object.keys(item)))).toEqual(
      new Set(["date", "clientId", "service", "workerId", "startTime", "endTime", "note"]),
    );
  });
});

describe("패턴 적용 — 이월 이력을 받지 못함 (설계 D6-05)", () => {
  it("받지 못했으면 이월이 부푼다고 알리고 적용을 막는다", async () => {
    panel({ historicalLoadFailed: true });
    await waitFor(() => expect(mocks.fetchValidation).toHaveBeenCalled());
    expect(screen.getByRole("alert").textContent).toContain("이월이 부풀고");
    await waitFor(() => expect(screen.queryByText("검증 중...")).toBeNull());
    expect(applyButton().disabled).toBe(true);
    fireEvent.click(applyButton());
    expect(mocks.save).not.toHaveBeenCalled();
  });
});
