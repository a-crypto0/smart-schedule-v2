// src/features/settings/components/ScheduleRecalcCard.test.tsx
// @vitest-environment jsdom
// 관리 › 데이터 '근무 다시 계산'(설계 E32 서버 몫 — D10-07) — 기본은 이번 달, 서비스를 골라야 미리 보기가 열리고, 미리 본 뒤에만
// 실행 단추가 생긴다. 고른 값을 바꾸면 미리 보기를 버린다(실행은 늘 보이는 미리 보기와 같은 범위).
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScheduleRecalcPreview } from "@/domain/schedule/scheduleRecalcApi";

const mocks = vi.hoisted(() => ({
  previewScheduleRecalc: vi.fn(),
  applyScheduleRecalc: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/services/scheduleRecalc.service", () => ({
  previewScheduleRecalc: mocks.previewScheduleRecalc,
  applyScheduleRecalc: mocks.applyScheduleRecalc,
}));
vi.mock("react-hot-toast", () => ({ default: mocks.toast }));

const { ScheduleRecalcCard } = await import("./ScheduleRecalcCard");

const PREVIEW: ScheduleRecalcPreview = {
  applied: false,
  readCount: 5,
  changeCount: 2,
  byService: { 돌봄코치: 1, 일용근로: 1 },
  months: ["2026-12"],
  items: [
    { id: "s1", date: "2026-12-02", service: "돌봄코치", clientName: "김민수", workerName: "이영희", startTime: "09:00", endTime: "13:00",
      hoursBefore: 3.5, hoursAfter: 4, bonusBefore: 0, bonusAfter: 0, splitOnly: false },
    { id: "s2", date: "2026-12-03", service: "일용근로", clientName: "박지원", workerName: "최수진", startTime: "14:00", endTime: "18:00",
      hoursBefore: 3.5, hoursAfter: 4, bonusBefore: 0, bonusAfter: 0, splitOnly: false },
  ],
  warnings: {
    workerMonthly: [{ workerId: "w1", workerName: "이영희", month: "2026-12", hours: 60, partial: false }],
    clientAnnual: [],
    failed: false,
    workerMonthlyLimitHours: 60,
  },
};

const DECEMBER = { from: "2026-12-01", to: "2026-12-31", services: ["돌봄코치", "일용근로"] };

function pickScenario8() {
  fireEvent.click(screen.getByRole("checkbox", { name: "돌봄코치" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "일용근로" }));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 8, 10));
  mocks.previewScheduleRecalc.mockReset().mockResolvedValue(PREVIEW);
  mocks.applyScheduleRecalc.mockReset().mockResolvedValue({ applied: true, changeCount: 2, updatedCount: 2, skippedCount: 0, months: ["2026-12"] });
  mocks.toast.success.mockReset();
  mocks.toast.error.mockReset();
  vi.spyOn(window, "confirm").mockReturnValue(true);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("ScheduleRecalcCard", () => {
  it("기본은 이번 달이고, 서비스를 고르기 전에는 미리 보기를 막는다 — 활동지원·자부담은 한 칸", () => {
    render(<ScheduleRecalcCard />);
    expect(screen.getByLabelText("시작일")).toHaveProperty("value", "2026-12-01");
    expect(screen.getByLabelText("종료일")).toHaveProperty("value", "2026-12-31");
    expect(screen.getByRole("checkbox", { name: "활동지원·자부담" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "미리 보기" })).toHaveProperty("disabled", true);
    pickScenario8();
    expect(screen.getByRole("button", { name: "미리 보기" })).toHaveProperty("disabled", false);
  });

  it("미리 보기 → 바뀔 근무·한도 알림 → 확인 뒤 실행하고 결과를 보인다", async () => {
    render(<ScheduleRecalcCard />);
    pickScenario8();
    fireEvent.click(screen.getByRole("button", { name: "미리 보기" }));
    expect(await screen.findByText("2건")).toBeTruthy();
    expect(mocks.previewScheduleRecalc).toHaveBeenCalledWith(DECEMBER);
    expect(screen.getByText("김민수")).toBeTruthy();
    expect(screen.getAllByText("3.5h → 4h")).toHaveLength(2);
    expect(screen.getByText(/이영희 2026-12 돌봄코치 60h — 한 사람 한 달 60시간 미만 규칙을 넘습니다/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "2건 다시 계산" }));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("근무 2건"));
    await waitFor(() => expect(mocks.applyScheduleRecalc).toHaveBeenCalledWith(DECEMBER));
    expect(await screen.findByText(/근무 2건을 다시 계산했습니다/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "2건 다시 계산" })).toBeNull();
  });

  it("확인 창에서 취소하면 실행하지 않는다", async () => {
    vi.mocked(window.confirm).mockReturnValue(false);
    render(<ScheduleRecalcCard />);
    pickScenario8();
    fireEvent.click(screen.getByRole("button", { name: "미리 보기" }));
    fireEvent.click(await screen.findByRole("button", { name: "2건 다시 계산" }));
    expect(mocks.applyScheduleRecalc).not.toHaveBeenCalled();
  });

  it("날짜나 서비스를 바꾸면 미리 보기를 버린다 — 실행 단추가 사라진다", async () => {
    render(<ScheduleRecalcCard />);
    pickScenario8();
    fireEvent.click(screen.getByRole("button", { name: "미리 보기" }));
    await screen.findByRole("button", { name: "2건 다시 계산" });
    fireEvent.change(screen.getByLabelText("종료일"), { target: { value: "2026-12-15" } });
    expect(screen.queryByRole("button", { name: "2건 다시 계산" })).toBeNull();
  });

  it("지난달부터 고르면 정산이 끝난 달일 수 있다고 알린다", () => {
    render(<ScheduleRecalcCard />);
    fireEvent.change(screen.getByLabelText("시작일"), { target: { value: "2026-11-01" } });
    expect(screen.getByText(/지난달 근무도 바뀝니다/)).toBeTruthy();
  });

  it("바뀔 근무가 없으면 실행 단추 없이 그렇다고 알린다", async () => {
    mocks.previewScheduleRecalc.mockResolvedValue({ ...PREVIEW, changeCount: 0, items: [], byService: {}, months: [] });
    render(<ScheduleRecalcCard />);
    pickScenario8();
    fireEvent.click(screen.getByRole("button", { name: "미리 보기" }));
    expect(await screen.findByText(/바뀔 근무가 없습니다/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /다시 계산$/ })).toBeNull();
  });

  it("그 사이 바뀐 근무가 섞여 건너뛴 건수가 있으면 다시 미리 보라고 알린다", async () => {
    mocks.applyScheduleRecalc.mockResolvedValue({ applied: true, changeCount: 2, updatedCount: 0, skippedCount: 2, months: ["2026-12"] });
    render(<ScheduleRecalcCard />);
    pickScenario8();
    fireEvent.click(screen.getByRole("button", { name: "미리 보기" }));
    fireEvent.click(await screen.findByRole("button", { name: "2건 다시 계산" }));
    expect(await screen.findByText(/2건은 건너뛰었습니다/)).toBeTruthy();
  });

  it("근무가 너무 많으면 날짜를 나누라고 알린다", async () => {
    mocks.previewScheduleRecalc.mockRejectedValue(new Error("invalid-recalc-too-many"));
    render(<ScheduleRecalcCard />);
    pickScenario8();
    fireEvent.click(screen.getByRole("button", { name: "미리 보기" }));
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith(expect.stringContaining("날짜를 나눠")));
  });
});
