// @vitest-environment jsdom
// src/features/calendar/components/ScenarioApplyModal.test.tsx
// 시나리오 작성 뒤 추가·수정된 근무가 삭제 대상일 때, 목록을 보여주고 확인을 받는지 고정한다.
// 배정할 수 없는 지원인력의 근무가 있으면 인력별로 보여 주고 반영을 막는다(사용자 결정 2026-11-18).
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

describe("ScenarioApplyModal — 배정할 수 없는 지원인력의 근무", () => {
  it("인력·이유·건수를 보여 주고, 막힌 이유가 있으면 반영할 수 없다", () => {
    const onConfirm = vi.fn();
    render(
      <ScenarioApplyModal
        isOpen name="1안" year={2026} month={11}
        addedCount={3} removedCount={1} keptCount={0} scopeLabel="대상자 1명"
        applying={false} promoteBlockedReason="배정할 수 없는 지원인력의 근무 3건이 있어 반영하지 않습니다."
        deletionReview={{ items: [], confirmed: true, setConfirmed: vi.fn() }}
        assignmentIssues={[
          { workerId: "w3", workerName: "인력 3", reason: "not-assigned", count: 2 },
          { workerId: "k1", workerName: "코치", reason: "not-worker", count: 1 },
        ]}
        onConfirm={onConfirm} onClose={vi.fn()}
      />,
    );
    expect(screen.getByText("배정할 수 없는 지원인력의 근무 3건")).toBeTruthy();
    expect(screen.getByText("인력 3")).toBeTruthy();
    expect(screen.getByText("이 대상자의 담당 아님")).toBeTruthy();
    expect(screen.getByText("2건")).toBeTruthy();
    expect(screen.getByText("지원인력 역할 없음")).toBeTruthy();
    const apply = screen.getByRole("button", { name: "실제로 반영" }) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    fireEvent.click(apply);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("없으면 상자를 그리지 않는다", () => {
    renderModal({ items: [], confirmed: true, setConfirmed: vi.fn() }, null);
    expect(screen.queryByText(/배정할 수 없는 지원인력/)).toBeNull();
  });
});
