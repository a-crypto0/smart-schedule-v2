// src/features/settings/components/SelfPayPanel.test.tsx
// @vitest-environment jsdom
// 자부담 명세서도 급여와 같은 경합을 겪었다 — 달을 옮기는 사이·실패 뒤에 이전 달 대상자 표가
// 새 달 머리글 아래 남고 CSV가 눌렸다(A6-002). 경합 자체는 useMonthlyReport 테스트가 고정하고,
// 여기서는 이 화면이 그 상태를 표·합계·CSV 단추에 제대로 잇는지만 본다.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applySelfPayRates, summarizeSelfPay, type SelfPaySummary } from "@/domain/payroll/selfPay";
import type { Schedule } from "@/types";

const services = vi.hoisted(() => ({ fetchSelfPaySummary: vi.fn() }));
// 시급은 Firestore 구독이라 리포트 응답보다 늦게 올 수 있다. deferred면 테스트가 스냅샷 시점을 직접 잡는다.
const rateFeed = vi.hoisted(() => ({
  deferred: false,
  listeners: new Map<string, (sheet: unknown) => void>(),
}));

vi.mock("@/services/report.service", () => ({ fetchSelfPaySummary: services.fetchSelfPaySummary }));
vi.mock("@/services/monthly-rate.service", () => ({
  subscribeMonthlyRate: (_scope: string, year: number, month: number, cb: (sheet: unknown) => void) => {
    if (!rateFeed.deferred) {
      cb({ defaultRate: 10000, rates: {} });
      return () => {};
    }
    const key = `${year}-${String(month).padStart(2, "0")}`;
    rateFeed.listeners.set(key, cb);
    return () => { rateFeed.listeners.delete(key); };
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
const NOVEMBER = summarizeSelfPay({
  schedules: [{
    ...OCTOBER_WORK,
    id: "sp-nov",
    date: "2026-11-03",
    clientId: "client-nov",
    clientName: "십일월대상자",
    createdAt: "2026-11-03T00:00:00.000Z",
    updatedAt: "2026-11-03T00:00:00.000Z",
  }],
  holidaySet: new Set(),
});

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

async function emitRate(key: string, defaultRate: number) {
  const listener = rateFeed.listeners.get(key);
  if (!listener) throw new Error(`${key} 시급 구독이 걸려 있지 않습니다`);
  await act(async () => { listener({ defaultRate, rates: {} }); });
}

const csvButton = () => screen.getByRole("button", { name: "CSV" }) as HTMLButtonElement;
const shows = (text: string) => screen.queryAllByText(new RegExp(text)).length > 0;

beforeEach(() => {
  vi.clearAllMocks();
  rateFeed.deferred = false;
  rateFeed.listeners.clear();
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

  it("11월 단가가 리포트보다 늦게 오면 그 사이 10월 단가로 매긴 CSV·총액을 내놓지 않는다", async () => {
    rateFeed.deferred = true;
    const won = (rate: number) => `${applySelfPayRates(NOVEMBER, { defaultRate: rate, rates: {} }).totalCost.toLocaleString()}원`;
    const reports = deferredReports();
    render(<SelfPayPanel />);
    await emitRate("2026-10", 10000);
    await reports.resolve("2026-10", OCTOBER);
    expect(csvButton().disabled).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "다음 달" }));
    await reports.resolve("2026-11", NOVEMBER);

    expect(shows("십일월대상자")).toBe(true);
    expect(csvButton().disabled).toBe(true);
    expect(screen.queryByText(won(10000), { selector: "p" })).toBeNull();

    await emitRate("2026-11", 12000);
    expect(csvButton().disabled).toBe(false);
    expect(screen.getByText(won(12000), { selector: "p" })).toBeTruthy();
  });
});

// 머리줄의 새로고침·달 이동과 불러오기 실패 띠 — 급여 화면과 같은 틀이다(MonthNav·ReportLoadError로 묶기 전 동작 고정).
describe("SelfPayPanel — 머리줄 단추와 실패 띠", () => {
  it("달 이동 단추는 'YYYY.MM'을 앞뒤로 옮긴다", async () => {
    const reports = deferredReports();
    render(<SelfPayPanel />);
    await reports.resolve("2026-10", OCTOBER);
    expect(screen.getByText("2026.10")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "이전 달" }));
    expect(screen.getByText("2026.09")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "다음 달" }));
    fireEvent.click(screen.getByRole("button", { name: "다음 달" }));
    expect(screen.getByText("2026.11")).toBeTruthy();
  });

  it("새로고침 단추는 불러오는 동안 막히고 돈다", async () => {
    const reports = deferredReports();
    render(<SelfPayPanel />);
    const refresh = screen.getByRole("button", { name: "새로고침" }) as HTMLButtonElement;
    expect(refresh.title).toBe("최신 데이터로 다시 계산");
    expect(refresh.disabled).toBe(true);
    expect(refresh.querySelector("svg")!.getAttribute("class")).toContain("animate-spin");
    await reports.resolve("2026-10", OCTOBER);
    expect(refresh.disabled).toBe(false);
    expect(refresh.querySelector("svg")!.getAttribute("class")).not.toContain("animate-spin");
  });

  it("실패 띠는 제목·오류 문구를 보이고 '다시 시도'가 같은 달을 새로 묻는다", async () => {
    const reports = deferredReports();
    render(<SelfPayPanel />);
    await reports.reject("2026-10", "자부담 서버 오류");
    expect(screen.getByText("자부담 데이터를 불러오지 못했습니다")).toBeTruthy();
    expect(screen.getByText("자부담 서버 오류")).toBeTruthy();
    const callsBefore = services.fetchSelfPaySummary.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(services.fetchSelfPaySummary.mock.calls.length).toBe(callsBefore + 1);
    expect(services.fetchSelfPaySummary.mock.calls.at(-1)!.slice(0, 2)).toEqual([2026, 10]);
  });
});
