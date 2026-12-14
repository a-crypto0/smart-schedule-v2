// src/features/settings/components/PayrollPanel.test.tsx
// @vitest-environment jsdom
// 급여명세서 CSV의 제목·파일명은 머리글의 달에서, 시간은 화면이 들고 있는 요약에서 온다.
// 둘이 다른 달이면 11월 이름으로 10월 시간이 든 명세서가 나간다 — 예전에는 달을 옮기는 사이,
// 불러오기가 실패한 뒤, 새로고침 응답이 늦게 온 뒤에 실제로 그랬다(A6-002).
// 시급은 인력 × 급여 종류로 입력하고, 주거코치 줄의 월급은 주거코치 표의 총급여와 같다(설계 D6-09).
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyPayrollRates, summarizePayroll, type PayrollSummary } from "@/domain/payroll/payroll";
import type { Schedule } from "@/types";

const services = vi.hoisted(() => ({ fetchPayrollSummary: vi.fn() }));
// 시급은 Firestore 구독이라 리포트 응답보다 늦게 올 수 있다. deferred면 테스트가 스냅샷 시점을 직접 잡는다.
const rateFeed = vi.hoisted(() => ({
  deferred: false,
  listeners: new Map<string, (sheet: unknown) => void>(),
}));

vi.mock("@/services/report.service", () => ({ fetchPayrollSummary: services.fetchPayrollSummary }));
vi.mock("@/services/house-coach.service", () => ({
  subscribeHouseCoachConfig: (cb: (config: null) => void) => { cb(null); return () => {}; },
  subscribeHouseCoachPayroll: (cb: (payroll: null) => void) => { cb(null); return () => {}; },
}));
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

import { PayrollPanel } from "@/features/settings/components/PayrollPanel";

function dayWork(date: string, workerId: string, workerName: string, endTime: string, hours: number): Schedule {
  return {
    id: `${workerId}-${date}`,
    date,
    clientId: "client-1",
    clientName: "대상자",
    service: "일용근로",
    workerId,
    workerName,
    startTime: "09:00",
    endTime,
    hours,
    note: "",
    createdBy: "admin-1",
    updatedBy: "admin-1",
    createdAt: `${date}T00:00:00.000Z`,
    updatedAt: `${date}T00:00:00.000Z`,
  };
}

const summaryOf = (schedule: Schedule): PayrollSummary =>
  summarizePayroll({ schedules: [schedule], houseCoachShifts: [], holidaySet: new Set() });

// 10월은 김가순 8시간, 11월은 박나래 4시간 — 화면에 어느 달 숫자가 남았는지 이름으로 가린다.
const OCTOBER = summaryOf(dayWork("2026-10-05", "w-oct", "김가순", "18:00", 8));
const NOVEMBER = summaryOf(dayWork("2026-11-03", "w-nov", "박나래", "13:00", 4));

interface PendingRequest {
  key: string;
  refresh: boolean;
  resolve: (summary: PayrollSummary) => void;
  reject: (error: Error) => void;
}

function deferredReports() {
  const pending: PendingRequest[] = [];
  services.fetchPayrollSummary.mockImplementation(
    (year: number, month: number, opts?: { refresh?: boolean }) => new Promise<PayrollSummary>((resolve, reject) => {
      pending.push({ key: `${year}-${String(month).padStart(2, "0")}`, refresh: opts?.refresh ?? false, resolve, reject });
    }),
  );
  function take(key: string, refresh: boolean): PendingRequest {
    const index = pending.findIndex((request) => request.key === key && request.refresh === refresh);
    if (index < 0) throw new Error(`${key}${refresh ? " 새로고침" : ""} 조회가 아직 나가지 않았습니다`);
    return pending.splice(index, 1)[0];
  }
  return {
    async resolve(key: string, summary: PayrollSummary, { refresh = false } = {}) {
      const request = take(key, refresh);
      await act(async () => { request.resolve(summary); });
    },
    async reject(key: string, message: string) {
      const request = take(key, false);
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
const shows = (name: string) => screen.queryAllByText(new RegExp(name)).length > 0;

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

describe("PayrollPanel — 화면 달과 다른 달의 표·CSV를 막는다", () => {
  it("다음 달을 누르면 응답 전에도 10월 표·합계가 사라지고 CSV가 막힌다", async () => {
    const reports = deferredReports();
    render(<PayrollPanel />);
    expect(csvButton().disabled).toBe(true);

    await reports.resolve("2026-10", OCTOBER);
    expect(csvButton().disabled).toBe(false);
    expect(shows("김가순")).toBe(true);
    expect(screen.getByText("80,000원", { selector: "p" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "다음 달" }));

    expect(screen.getByText("2026.11")).toBeTruthy();
    expect(csvButton().disabled).toBe(true);
    expect(shows("김가순")).toBe(false);
    expect(screen.queryByText("80,000원")).toBeNull();
    expect(screen.queryByText("8h")).toBeNull();
  });

  it("11월 조회가 실패하면 오류 배너 아래 10월 표를 남기지 않고 CSV도 막는다", async () => {
    const reports = deferredReports();
    render(<PayrollPanel />);
    await reports.resolve("2026-10", OCTOBER);
    expect(csvButton().disabled).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "다음 달" }));
    await reports.reject("2026-11", "admin-required");

    await screen.findByText("급여 데이터를 불러오지 못했습니다");
    expect(shows("김가순")).toBe(false);
    expect(csvButton().disabled).toBe(true);
  });

  it("새로고침한 10월 응답이 11월로 넘긴 뒤 늦게 와도 11월 표를 덮지 않는다", async () => {
    const reports = deferredReports();
    render(<PayrollPanel />);
    await reports.resolve("2026-10", OCTOBER);
    expect(csvButton().disabled).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "새로고침" }));
    // 다시 받는 중에는 같은 달 표라도 CSV를 막는다 — 곧 바뀔 숫자다.
    expect(csvButton().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "다음 달" }));

    await reports.resolve("2026-11", NOVEMBER);
    expect(shows("박나래")).toBe(true);
    await reports.resolve("2026-10", OCTOBER, { refresh: true });

    expect(screen.getByText("2026.11")).toBeTruthy();
    expect(shows("김가순")).toBe(false);
    expect(shows("박나래")).toBe(true);
    expect(csvButton().disabled).toBe(false);
  });

  it("다 불러온 달의 CSV는 그 달 제목·파일명과 그 달 시간으로 만든다", async () => {
    const reports = deferredReports();
    const downloads: string[] = [];
    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((blob: Blob) => { blobs.push(blob); return "blob:payroll"; });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push(this.download);
    });

    render(<PayrollPanel />);
    await reports.resolve("2026-10", OCTOBER);
    expect(csvButton().disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "다음 달" }));
    await reports.resolve("2026-11", NOVEMBER);
    expect(csvButton().disabled).toBe(false);

    fireEvent.click(csvButton());

    expect(downloads).toEqual(["payroll-2026-11.csv"]);
    const csv = await blobs[0].text();
    expect(csv).toContain("2026년 11월 급여명세서");
    expect(csv).toContain("박나래");
    expect(csv).not.toContain("김가순");
  });

  it("11월 시급이 리포트보다 늦게 오면 그 사이 10월 시급으로 매긴 CSV·총액을 내놓지 않는다", async () => {
    rateFeed.deferred = true;
    const won = (rate: number) => `${applyPayrollRates(NOVEMBER, { defaultRate: rate, rates: {} }, null).totalPay.toLocaleString()}원`;
    const reports = deferredReports();
    render(<PayrollPanel />);
    await emitRate("2026-10", 10000);
    await reports.resolve("2026-10", OCTOBER);
    expect(csvButton().disabled).toBe(false);
    expect(screen.getByText("80,000원", { selector: "p" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "다음 달" }));
    await reports.resolve("2026-11", NOVEMBER);

    // 11월 시간은 왔지만 시급은 아직 10월 것(10,000원)이다 — 11월 이름의 명세서를 만들면 안 된다.
    expect(shows("박나래")).toBe(true);
    expect(csvButton().disabled).toBe(true);
    expect(screen.queryByText(won(10000), { selector: "p" })).toBeNull();
    expect(screen.getByText("—", { selector: "p" })).toBeTruthy();

    await emitRate("2026-11", 12000);
    expect(csvButton().disabled).toBe(false);
    expect(screen.getByText(won(12000), { selector: "p" })).toBeTruthy();
  });
});

// 머리줄의 새로고침·달 이동과 불러오기 실패 띠 — 자부담 화면과 같은 틀이다(MonthNav·ReportLoadError로 묶기 전 동작 고정).
describe("PayrollPanel — 머리줄 단추와 실패 띠", () => {
  it("달 이동 단추는 'YYYY.MM'을 앞뒤로 옮긴다", async () => {
    const reports = deferredReports();
    render(<PayrollPanel />);
    await reports.resolve("2026-10", OCTOBER);
    expect(screen.getByText("2026.10")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "이전 달" }));
    expect(screen.getByText("2026.09")).toBeTruthy();
  });

  it("새로고침 단추는 불러오는 동안 막히고 돈다", async () => {
    const reports = deferredReports();
    render(<PayrollPanel />);
    const refresh = screen.getByRole("button", { name: "새로고침" }) as HTMLButtonElement;
    expect(refresh.title).toBe("최신 데이터로 다시 계산");
    expect(refresh.disabled).toBe(true);
    await reports.resolve("2026-10", OCTOBER);
    expect(refresh.disabled).toBe(false);
  });

  it("실패 띠는 제목·오류 문구를 보이고 '다시 시도'가 같은 달을 새로 묻는다", async () => {
    const reports = deferredReports();
    render(<PayrollPanel />);
    await reports.reject("2026-10", "급여 서버 오류");
    expect(screen.getByText("급여 데이터를 불러오지 못했습니다")).toBeTruthy();
    expect(screen.getByText("급여 서버 오류")).toBeTruthy();
    const callsBefore = services.fetchPayrollSummary.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(services.fetchPayrollSummary.mock.calls.length).toBe(callsBefore + 1);
  });
});

describe("PayrollPanel — 급여 종류별 시급과 주거코치 한 식 (설계 D6-09)", () => {
  const COACH_SHIFT = {
    id: "shift-1", coachId: "w-nov", coachName: "박나래", date: "2026-10-06", startTime: "20:00", endTime: "08:00",
    isOvernightEnd: true, breakMinutes: 60, note: "", createdBy: "admin-1", updatedBy: "admin-1",
    createdAt: "2026-10-06T00:00:00.000Z", updatedAt: "2026-10-06T00:00:00.000Z",
  };
  // 박나래 — 일용근로 4h와 돌봄코치 4h, 주거코치 야간 1번을 겸한다.
  const MIXED = summarizePayroll({
    schedules: [
      dayWork("2026-10-05", "w-nov", "박나래", "13:00", 4),
      { ...dayWork("2026-10-07", "w-nov", "박나래", "13:00", 4), id: "w-nov-care", service: "돌봄코치" },
    ],
    houseCoachShifts: [COACH_SHIFT],
    holidaySet: new Set(),
  });

  it("한 사람이 급여 종류마다 시급 칸을 따로 갖고, 한 칸을 고치면 그 줄 월급만 바뀐다", async () => {
    const reports = deferredReports();
    render(<PayrollPanel />);
    await reports.resolve("2026-10", MIXED);

    const care = screen.getByLabelText("박나래 돌봄코치 시급") as HTMLInputElement;
    const day = screen.getByLabelText("박나래 일용근로 시급") as HTMLInputElement;
    expect(screen.getByLabelText("박나래 주거코치 근무 시급")).toBeTruthy();
    expect(care.placeholder).toBe("기본 10,000");
    expect(screen.getAllByText("40,000원")).toHaveLength(2);

    fireEvent.change(care, { target: { value: "15000" } });
    expect(screen.getByText("60,000원")).toBeTruthy();
    expect(screen.getAllByText("40,000원")).toHaveLength(1);
    expect(day.value).toBe("");
  });

  it("주거코치 줄의 월급은 주거코치 표의 총급여와 같고, 총 월 지급액에 그 값으로 더한다", async () => {
    const reports = deferredReports();
    render(<PayrollPanel />);
    await reports.resolve("2026-10", MIXED);

    const pay = applyPayrollRates(MIXED, { defaultRate: 10000, rates: {} }, null);
    const coachTotal = pay.coach.rows[0].totalPay;
    expect(screen.getAllByText(`${coachTotal.toLocaleString()}원`).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("주거코치 표 8항목 합")).toBeTruthy();
    expect(screen.getByText(`${(80000 + coachTotal).toLocaleString()}원`, { selector: "p" })).toBeTruthy();
  });
});
