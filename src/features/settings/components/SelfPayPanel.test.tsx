// @vitest-environment jsdom
// src/features/settings/components/SelfPayPanel.test.tsx
// 자부담 명세서도 급여와 같은 경합을 겪었다 — 달을 옮기는 사이·실패 뒤에 이전 달 대상자 표가
// 새 달 머리글 아래 남고 CSV가 눌렸다(A6-002). 경합 자체는 useMonthlyReport 테스트가 고정하고,
// 여기서는 이 화면이 그 상태를 표·합계·CSV 단추에 제대로 잇는지만 본다.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { summarizeSelfPay, type SelfPaySummary } from "@/domain/payroll/selfPay";
import type { Schedule } from "@/types";

const services = vi.hoisted(() => ({ fetchSelfPaySummary: vi.fn() }));

vi.mock("@/services/report.service", () => ({ fetchSelfPaySummary: services.fetchSelfPaySummary }));
vi.mock("@/services/monthly-rate.service", () => ({
  subscribeMonthlyRate: (_scope: string, _year: number, _month: number, cb: (sheet: unknown) => void) => {
    cb({ defaultRate: 10000, rates: {} });
    return () => {};
  },
  fetchMonthlyRate: vi.fn(async () => null),
  saveMonthlyRate: vi.fn(async () => {}),
}));
vi.mock("react-hot-toast", () => ({
  default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

import { SelfPayPanel } from "@/features/settings/components/SelfPayPanel";

const OCTOBER_WORK = {
  id: "sp-oct",
  date: "2026-10-05",
  clientId: "client-oct",
  clientName: "시월대상자",
  service: "자부담",
  workerId: "worker-1",
  workerName: "지원인력1",
  startTime: "09:00",
  endTime: "12:00",
  hours: 3,
  note: "",
  createdBy: "admin-1",
  updatedBy: "admin-1",
  createdAt: "2026-10-05T00:00:00.000Z",
  updatedAt: "2026-10-05T00:00:00.000Z",
} satisfies Schedule;

const OCTOBER = summarizeSelfPay({ schedules: [OCTOBER_WORK], holidaySet: new Set() });

function deferredReports() {
  const pending = new Map<string, { resolve: (s: SelfPaySummary) => void; reject: (e: Error) => void }>();
  services.fetchSelfPaySummary.mockImplementation(
    (year: number, month: number) => new Promise<SelfPaySummary>((resolve, reject) => {
      pending.set(`${year}-${String(month).padStart(2, "0")}`, { resolve, reject });
    }),
  );
  function take(key: string) {
    const request = pending.get(key);
    if (!request) throw new Error(`${key} 조회가 아직 나가지 않았습니다`);
    pending.delete(key);
    return request;
  }
  return {
    async resolve(key: string, summary: SelfPaySummary) {
      const request = take(key);
      await act(async () => { request.resolve(summary); });
    },
    async reject(key: string, message: string) {
      const request = take(key);
      await act(async () => { request.reject(new Error(message)); });
    },
  };
}

const csvButton = () => screen.getByRole("button", { name: "CSV" }) as HTMLButtonElement;
const shows = (text: string) => screen.queryAllByText(new RegExp(text)).length > 0;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 9, 15));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("SelfPayPanel — 화면 달과 다른 달의 표·CSV를 막는다", () => {
  it("다음 달을 누르면 응답 전에도 10월 대상자 표와 합계가 사라지고 CSV가 막힌다", async () => {
    const reports = deferredReports();
    render(<SelfPayPanel />);
    expect(csvButton().disabled).toBe(true);

    await reports.resolve("2026-10", OCTOBER);
    expect(csvButton().disabled).toBe(false);
    expect(shows("시월대상자")).toBe(true);
    expect(screen.getByText("30,000원", { selector: "p" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "다음 달" }));

    expect(screen.getByText("2026.11")).toBeTruthy();
    expect(csvButton().disabled).toBe(true);
    expect(shows("시월대상자")).toBe(false);
    expect(screen.queryByText("30,000원")).toBeNull();
  });

  it("11월 조회가 실패해도 10월 표를 남기지 않고 CSV를 막는다", async () => {
    const reports = deferredReports();
    render(<SelfPayPanel />);
    await reports.resolve("2026-10", OCTOBER);

    fireEvent.click(screen.getByRole("button", { name: "다음 달" }));
    await reports.reject("2026-11", "admin-required");

    expect(screen.getByText("자부담 데이터를 불러오지 못했습니다")).toBeTruthy();
    expect(shows("시월대상자")).toBe(false);
    expect(csvButton().disabled).toBe(true);
  });
});
