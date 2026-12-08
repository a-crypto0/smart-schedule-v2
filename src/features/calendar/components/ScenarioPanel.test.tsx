// src/features/calendar/components/ScenarioPanel.test.tsx
// @vitest-environment jsdom
// 시나리오 이름 입력의 예시 — 한자(案) 없이 한글로 쓴다(A5-055, 고령 사용자 화면).
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ScenarioPanel } from "@/features/calendar/components/ScenarioPanel";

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
