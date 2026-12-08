// src/features/calendar/components/useAutoRosterScenario.test.tsx
// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Schedule, ScenarioWriteInput } from "@/types";

const save = vi.hoisted(() => vi.fn<(input: ScenarioWriteInput) => Promise<string>>());
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/services/scenario.service", () => ({ saveScenario: save }));
vi.mock("react-hot-toast", () => ({ default: notify }));
import { useAutoRosterScenario } from "./useAutoRosterScenario";

function row(id: string, values: Partial<Schedule> = {}): Schedule {
  return { id, clientId: "c1", clientName: "대상자", date: "2026-09-02", service: "돌봄코치", workerId: "w1", workerName: "인력", startTime: "09:00", endTime: "12:00", hours: 0, note: "", createdBy: "", updatedBy: "", createdAt: "", updatedAt: "original-version", ...values };
}

describe("자동 생성 시나리오 새 창", () => {
  beforeEach(() => { vi.clearAllMocks(); save.mockResolvedValue("scenario-new"); });

  it("선택한 월의 실제 원본 전체를 baseline으로 저장하고 새 창만 연다", async () => {
    const original = [row("kept"), row("removed"), row("other-client", { clientId: "c2" }), row("other-month", { date: "2026-08-31" }), row("holiday", { isPublicHolidaySession: true })];
    const sourceCopy = structuredClone(original);
    const popup = { opener: {}, document: { title: "", body: { textContent: "" } }, location: { href: "" }, close: vi.fn() };
    const open = vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
    const onClose = vi.fn();
    const hook = renderHook(() => useAutoRosterScenario({ year: 2026, month: 9, scopeClientIds: ["c1", "c-zero"], originalSchedules: original, holidaySet: new Set(), onClose }));
    await act(async () => { await hook.result.current.createScenario("AI 조정", [row("kept"), row("added"), original[2], original[4]]); });
    expect(open).toHaveBeenCalledWith("about:blank", "_blank", expect.any(String));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({
      scopeClientIds: ["c1", "c-zero"],
      baseline: [
        { id: "kept", clientId: "c1", updatedAt: "original-version", fingerprint: expect.stringMatching(/^[0-9a-f]{16}$/) },
        { id: "removed", clientId: "c1", updatedAt: "original-version", fingerprint: expect.stringMatching(/^[0-9a-f]{16}$/) },
      ],
      snapshot: [expect.objectContaining({ id: "kept", hours: 3 }), expect.objectContaining({ id: "added", hours: 3 })],
    }));
    expect(popup.opener).toBeNull();
    expect(popup.location.href).toContain("scenario=scenario-new");
    expect(popup.location.href).toContain("date=2026-09-01");
    expect(popup.location.href).toContain("clients=c1%2Cc-zero");
    expect(original).toEqual(sourceCopy);
    expect(onClose).toHaveBeenCalledOnce();
    open.mockRestore();
  });

  it("팝업이 차단돼도 시나리오를 저장하고 목록에서 열도록 안내한다", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const onClose = vi.fn();
    const hook = renderHook(() => useAutoRosterScenario({ year: 2026, month: 9, scopeClientIds: ["c1"], originalSchedules: [], holidaySet: new Set(), onClose }));
    await act(async () => { await hook.result.current.createScenario("안", []); });
    expect(save).toHaveBeenCalledOnce();
    expect(notify.error).toHaveBeenCalledWith(expect.stringContaining("목록"));
    expect(onClose).toHaveBeenCalledOnce();
    open.mockRestore();
  });

  it("미선택 대상자와 공유하는 인력 가산 한도를 함께 계산한다", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const original = [
      row("other", { clientId: "c2", service: "활동지원", startTime: "08:00", endTime: "16:00" }),
      row("target", { service: "활동지원", startTime: "16:00", endTime: "20:00" }),
    ];
    const hook = renderHook(() => useAutoRosterScenario({ year: 2026, month: 9, scopeClientIds: ["c1"], originalSchedules: original, holidaySet: new Set(["2026-09-02"]), onClose: vi.fn() }));
    await act(async () => { await hook.result.current.createScenario("안", [original[1]]); });
    const saved = save.mock.calls[0][0];
    expect(saved.snapshot).toHaveLength(1);
    expect(saved.snapshot[0].id).toBe("target");
    expect(saved.snapshot[0].bonusHours ?? 0).toBe(0);
    open.mockRestore();
  });

  it("저장이 실패하면 빈 창을 닫고 재시도할 수 있다", async () => {
    const close = vi.fn();
    const open = vi.spyOn(window, "open").mockReturnValue({ opener: null, document: { body: {} }, close } as unknown as Window);
    save.mockRejectedValue(new Error("network-error"));
    const onClose = vi.fn();
    const hook = renderHook(() => useAutoRosterScenario({ year: 2026, month: 9, scopeClientIds: ["c1"], originalSchedules: [], holidaySet: new Set(), onClose }));
    await act(async () => { await hook.result.current.createScenario("안", []); });
    expect(close).toHaveBeenCalledOnce();
    expect(hook.result.current.applying).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
    open.mockRestore();
  });
});
