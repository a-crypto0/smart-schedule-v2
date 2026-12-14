// src/features/calendar/components/VoucherAutoFillPanel.test.tsx
// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Schedule } from "@/types";
import type { VoucherFillPlan } from "@/domain/voucher/voucherAutoFill";
import { validateScheduleInput } from "@/domain/schedule/scheduleValidation";

const mocks = vi.hoisted(() => ({
  buildPlan: vi.fn(), save: vi.fn(), remove: vi.fn(), prices: vi.fn(),
  success: vi.fn(), error: vi.fn(),
}));
vi.mock("@/domain/voucher/voucherAutoFill", () => ({ buildVoucherFillPlan: mocks.buildPlan }));
vi.mock("@/services/schedule.service", () => ({ saveSchedulesBatch: mocks.save, deleteSchedulesBatch: mocks.remove }));
vi.mock("@/services/unit-price.service", () => ({ fetchUnitPricesByYear: mocks.prices }));
vi.mock("react-hot-toast", () => ({ default: { success: mocks.success, error: mocks.error } }));

import { VoucherAutoFillPanel } from "./VoucherAutoFillPanel";

const schedule: Schedule = {
  id: "schedule1", date: "2026-09-02", clientId: "client1", clientName: "대상자",
  service: "활동지원", workerId: "worker1", workerName: "지원인력",
  startTime: "09:00", endTime: "12:00", hours: 3, note: "",
  createdBy: "staff1", updatedBy: "staff1", createdAt: "2026-09-01T00:00:00Z", updatedAt: "2026-09-01T00:00:00Z",
};

function plan(patch: Partial<VoucherFillPlan> = {}): VoucherFillPlan {
  return { additions: [], conversions: [], removals: [], byClient: [], conflicts: 0, softLimitHits: [], ...patch };
}

function panel(overrides: Partial<ComponentProps<typeof VoucherAutoFillPanel>> = {}) {
  const onClose = vi.fn();
  const onOpenAutoRoster = vi.fn();
  render(<VoucherAutoFillPanel
    year={2026} month={9} holidaySet={new Set()} holidays={[]} clients={[]}
    selectedClientIds={[]} currentSchedules={[schedule]} historicalSchedules={[]}
    historicalLoading={false} historicalLoadFailed={false} patterns={[]}
    onClose={onClose} onOpenAutoRoster={onOpenAutoRoster} {...overrides}
  />);
  return { onClose, onOpenAutoRoster };
}

function applyButton(): HTMLButtonElement {
  return screen.getByRole("button", { name: "제안 적용" });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.prices.mockResolvedValue([]);
  mocks.save.mockResolvedValue(undefined);
  mocks.remove.mockResolvedValue(undefined);
  mocks.buildPlan.mockReturnValue(plan({ conversions: [{ schedule, toService: "자부담", reason: "자부담 전환" }] }));
  vi.spyOn(window, "confirm").mockReturnValue(true);
});

describe("바우처 조정 제안 적용", () => {
  it("적용 전에 건수와 함께 묻고, 취소하면 지우지도 저장하지도 않는다 (설계 D9-02 — 한 번에 되돌릴 수 없다)", async () => {
    mocks.buildPlan.mockReturnValue(plan({
      conversions: [{ schedule, toService: "자부담", reason: "자부담 전환" }],
      removals: [{ ...schedule, id: "schedule2" }],
    }));
    vi.mocked(window.confirm).mockReturnValue(false);
    panel();
    await waitFor(() => expect(applyButton().disabled).toBe(false));
    fireEvent.click(applyButton());

    expect(window.confirm).toHaveBeenCalledTimes(1);
    const question = vi.mocked(window.confirm).mock.calls[0][0] ?? "";
    expect(question).toContain("실제 근무에 바로 반영합니다");
    expect(question).toContain("변경 1건 · 축소(지우기) 1건");
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("메모가 없던 기존 근무의 서비스 전환은 빈 메모로 보정해 API 입력 검증을 통과한다", async () => {
    const legacySchedule = { ...schedule, note: undefined } as unknown as Schedule;
    expect(() => validateScheduleInput(legacySchedule)).toThrow("invalid-schedule-input");
    mocks.buildPlan.mockReturnValue(plan({ conversions: [{ schedule: legacySchedule, toService: "자부담", reason: "자부담 전환" }] }));
    const { onClose } = panel();
    await waitFor(() => expect(applyButton().disabled).toBe(false));
    fireEvent.click(applyButton());
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    const writes = mocks.save.mock.calls[0][0];
    expect(writes).toEqual([{
      id: "schedule1", date: "2026-09-02", clientId: "client1", service: "자부담", workerId: "worker1",
      startTime: "09:00", endTime: "12:00", note: "",
    }]);
    expect(() => validateScheduleInput(writes[0])).not.toThrow();
    expect(mocks.remove).not.toHaveBeenCalled();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("2인 동시 지원 근무의 서비스 전환은 바꿀 서비스도 2인 지원이 될 때만 표시를 싣는다 (A2-006)", async () => {
    const paired = { ...schedule, pairSupport: true };
    mocks.buildPlan.mockReturnValue(plan({ conversions: [
      { schedule: paired, toService: "자부담", reason: "자부담 전환" },
      { schedule: { ...paired, id: "schedule2", date: "2026-09-03" }, toService: "방문요양", reason: "장기요양 재배치" },
    ] }));
    panel();
    await waitFor(() => expect(applyButton().disabled).toBe(false));
    fireEvent.click(applyButton());
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    const writes = mocks.save.mock.calls[0][0];
    expect(writes[0]).toMatchObject({ id: "schedule1", service: "자부담", pairSupport: true });
    expect(writes[1]).toMatchObject({ id: "schedule2", service: "방문요양" });
    expect(writes[1]).not.toHaveProperty("pairSupport");
    expect(() => writes.map(validateScheduleInput)).not.toThrow();
  });

  it("2인 동시 지원이라 남긴 초과가 있으면 근무 창에서 조정하라고 알린다 (A2-006)", async () => {
    mocks.buildPlan.mockReturnValue(plan({ byClient: [{
      clientId: "client1", clientName: "대상자", vouchers: [], hasOver: true, strategy: "selfPay",
      suggestedAddCount: 0, suggestedConvertCount: 0, suggestedRemoveCount: 0, noHistory: false, pairSupportKeptCount: 2,
    }] }));
    panel();
    expect(await screen.findByText("2인 동시 지원 근무 2건은 바꾸지 않아 초과가 남습니다. 근무 창에서 직접 조정하세요.")).toBeTruthy();
  });

  it("잘못된 추가 근무가 있으면 삭제와 저장 모두 실행하기 전에 전체 적용을 막는다", async () => {
    mocks.buildPlan.mockReturnValue(plan({ additions: [{ ...schedule, workerId: "" }], removals: [schedule] }));
    const { onClose } = panel();
    await waitFor(() => expect(applyButton().disabled).toBe(false));
    fireEvent.click(applyButton());
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith(expect.stringContaining("입력값이 올바르지")));
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each([
    { historicalLoading: true, historicalLoadFailed: false },
    { historicalLoading: false, historicalLoadFailed: true },
  ])("지난 사용량이 준비되지 않았으면 적용 버튼을 비활성화한다: %j", async (props) => {
    panel(props);
    await waitFor(() => expect(mocks.prices).toHaveBeenCalledWith(2026));
    if (props.historicalLoadFailed) {
      await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("지난 사용량을 불러오지 못해"));
    }
    expect(applyButton().disabled).toBe(true);
    fireEvent.click(applyButton());
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("단가표 조회가 실패하면 잔여 계산이 불완전한 제안을 적용하지 못한다", async () => {
    mocks.prices.mockRejectedValue(new Error("offline"));
    panel();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("단가표를 불러오지 못해"));
    expect(applyButton().disabled).toBe(true);
    fireEvent.click(applyButton());
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("AI 조정안 버튼은 자동 생성 화면을 여는 콜백을 호출한다", async () => {
    const { onOpenAutoRoster } = panel();
    await waitFor(() => expect(applyButton().disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "AI로 조정안 만들기" }));
    expect(onOpenAutoRoster).toHaveBeenCalledTimes(1);
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });
});
