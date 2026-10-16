// @vitest-environment jsdom
// src/features/calendar/components/ScenarioApplyModal.test.tsx
// 시나리오 작성 뒤 추가·수정된 근무가 삭제 대상일 때, 목록을 보여주고 확인을 받는지 고정한다.
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ScenarioApplyModal, type ScenarioDeletionReview } from "@/features/calendar/components/ScenarioApplyModal";
import type { Schedule } from "@/types";

const schedule: Schedule = {
  id: "s1", date: "2026-11-05", clientId: "c1", clientName: "가나다", service: "활동지원",
  workerId: "w1", workerName: "이정희", startTime: "09:00", endTime: "12:00", hours: 3,
  note: "", createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
};

function renderModal(review: ScenarioDeletionReview, blockedReason: string | null) {
  const onConfirm = vi.fn();
  render(
    <ScenarioApplyModal
      isOpen name="1안" year={2026} month={11}
      addedCount={1} removedCount={1} keptCount={0} scopeLabel="대상자 1명"
      applying={false} promoteBlockedReason={blockedReason} deletionReview={review}
      onConfirm={onConfirm} onClose={vi.fn()}
    />,
  );
  return { onConfirm };
}

describe("ScenarioApplyModal — 확인이 필요한 삭제", () => {
  it("확인 대상이 없으면 목록을 그리지 않는다", () => {
    renderModal({ items: [], confirmed: true, setConfirmed: vi.fn() }, null);
    expect(screen.queryByText(/확인이 필요한 삭제/)).toBeNull();
    expect((screen.getByRole("button", { name: "실제로 반영" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("목록과 사유를 보여주고, 체크하기 전에는 반영할 수 없다", () => {
    const setConfirmed = vi.fn();
    renderModal({ items: [{ schedule, reason: "added" }], confirmed: false, setConfirmed }, "확인 필요");
    expect(screen.getByText("확인이 필요한 삭제 1건")).toBeTruthy();
    expect(screen.getByText("11/05 09:00–12:00")).toBeTruthy();
    expect(screen.getByText("작성 후 추가")).toBeTruthy();
    expect((screen.getByRole("button", { name: "실제로 반영" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole("checkbox", { name: /위 근무도 지우고/ }));
    expect(setConfirmed).toHaveBeenCalledWith(true);
  });

  it("확인한 뒤에는 반영할 수 있다", () => {
    const { onConfirm } = renderModal({ items: [{ schedule, reason: "modified" }], confirmed: true, setConfirmed: vi.fn() }, null);
    expect((screen.getByRole("checkbox", { name: /위 근무도 지우고/ }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "실제로 반영" }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});
