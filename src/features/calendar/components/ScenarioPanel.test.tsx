// src/features/calendar/components/ScenarioPanel.test.tsx
// @vitest-environment jsdom
// 시나리오 이름 입력의 예시 — 한자(案) 없이 한글로 쓴다(A5-055, 고령 사용자 화면).
// 목록은 반영한 시나리오에 '반영됨'·'반영 중단'과 사람·건수를 보인다(설계 D4-05).
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ScenarioPanel } from "@/features/calendar/components/ScenarioPanel";
import type { ScheduleScenario } from "@/types";

describe("ScenarioPanel 이름 입력", () => {
  it("예시 문구에 한자가 없다", () => {
    render(
      <ScenarioPanel
        year={2026} month={11} scenarios={[]} activeId={null} sourceCount={3} canCreate
        onCreate={vi.fn()} onOpen={vi.fn()} onExit={vi.fn()} onRename={vi.fn()} onRemove={vi.fn()} onClose={vi.fn()}
      />,
    );
    const placeholder = (screen.getByLabelText("새 시나리오 만들기") as HTMLInputElement).placeholder;
    expect(placeholder).toBe("예: 직원A 휴가안");
    expect(placeholder).not.toMatch(/[一-鿿]/);
  });
});

describe("ScenarioPanel 반영 결과", () => {
  const base: ScheduleScenario = {
    id: "sc1", name: "8월 1안", year: 2026, month: 8, snapshot: [], ownerId: "u1",
    createdBy: "u1", updatedBy: "u1", createdAt: "2026-08-01T00:00:00.000Z", updatedAt: "2026-08-02T00:00:00.000Z",
  };
  const promotion = { at: "2026-08-20T05:00:00.000Z", by: "u1", byName: "김직원", added: 3, deleted: 2 };

  function renderList(scenarios: ScheduleScenario[]) {
    render(
      <ScenarioPanel
        year={2026} month={8} scenarios={scenarios} activeId={null} sourceCount={0} canCreate={false}
        onCreate={vi.fn()} onOpen={vi.fn()} onExit={vi.fn()} onRename={vi.fn()} onRemove={vi.fn()} onClose={vi.fn()}
      />,
    );
  }

  it("반영한 적 없는 시나리오에는 표시가 없다", () => {
    renderList([base]);
    expect(screen.queryByText("반영됨")).toBeNull();
    expect(screen.queryByText("반영 중단")).toBeNull();
  });

  it("반영됨 — 사람과 보낸 건수를 보인다", () => {
    renderList([{ ...base, promotion: { ...promotion, status: "promoted" } }]);
    expect(screen.getByText("반영됨")).toBeTruthy();
    expect(screen.getByText(/김직원 \(추가 3건 · 삭제 2건\)/)).toBeTruthy();
  });

  it("반영 중단 — 실제 근무표가 반만 바뀌었을 수 있다고 알린다", () => {
    renderList([{ ...base, promotion: { ...promotion, status: "interrupted" } }]);
    expect(screen.getByText("반영 중단")).toBeTruthy();
    expect(screen.getByText(/반만 바뀌었을 수 있습니다/)).toBeTruthy();
  });
});
