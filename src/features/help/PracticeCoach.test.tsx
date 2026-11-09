// @vitest-environment jsdom
// src/features/help/PracticeCoach.test.tsx
// 따라 하기 창 — 연습을 시작하면 뜨고, 체크·접기·그만하기가 다음 화면까지 이어진다.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));

const { PracticeCoach } = await import("./PracticeCoach");
const { resetPracticeStoreForTest, startPractice } = await import("./practiceStore");

describe("PracticeCoach", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetPracticeStoreForTest();
  });
  afterEach(cleanup);

  it("연습을 시작하기 전에는 아무것도 그리지 않는다", () => {
    const { container } = render(<PracticeCoach />);
    expect(container.innerHTML).toBe("");
  });

  it("체크한 단계가 저장되고, 다른 화면의 단계에는 바로 가기가 붙는다", () => {
    render(<PracticeCoach />);
    act(() => startPractice("read-schedule"));

    expect(screen.getByRole("region", { name: "따라 하기: 근무표 읽기" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "근무표 열기 →" }).getAttribute("href")).toBe("/calendar");

    fireEvent.click(screen.getByRole("checkbox", { name: "1단계 했어요" }));
    expect(screen.getByText("따라 하기 · 1/5단계")).toBeTruthy();
    expect(JSON.parse(window.localStorage.getItem("smart-schedule:practice") ?? "{}").done).toEqual({ "read-schedule": [0] });
  });

  it("접으면 작은 단추만 남고, 그만하면 사라진다", () => {
    const { container } = render(<PracticeCoach />);
    act(() => startPractice("basics"));

    fireEvent.click(screen.getByRole("button", { name: "따라 하기 작게 접기" }));
    fireEvent.click(screen.getByRole("button", { name: /따라 하기 펼치기/ }));
    fireEvent.click(screen.getByRole("button", { name: "그만하기" }));
    expect(container.innerHTML).toBe("");
  });

  it("저장된 연습은 새로 열어도 이어진다", () => {
    window.localStorage.setItem("smart-schedule:practice", JSON.stringify({ lessonId: "basics", done: { basics: [0, 1] } }));
    render(<PracticeCoach />);
    expect(screen.getByText("따라 하기 · 2/4단계")).toBeTruthy();
  });

  // 휴대폰 연습(화면 둘러보기·근무표 읽기·내 근무 시간)은 근무표 상단 줄의 '더보기'와 머리줄 '가+'를
  // 누르라고 한다. 창이나 접은 알약이 머리줄 바로 밑(top-[4.5rem])에 뜨면 그 단추를 덮는다(A6-009).
  // 실제 겹침은 e2e(휴대폰 화면)가 보고, 여기서는 배치 규칙이 위쪽으로 돌아가지 않게만 막는다.
  it("휴대폰에서는 창과 접은 알약을 아래 탭 바로 위에 둔다 — 근무표 상단 줄을 비운다", () => {
    render(<PracticeCoach />);
    act(() => startPractice("read-schedule"));
    const panel = screen.getByRole("region", { name: "따라 하기: 근무표 읽기" });
    expect(panel.className).not.toMatch(/(^|\s)top-/);
    expect(panel.className).toContain("bottom-[calc(4.75rem+env(safe-area-inset-bottom))]");

    fireEvent.click(screen.getByRole("button", { name: "따라 하기 작게 접기" }));
    const pill = screen.getByRole("button", { name: /따라 하기 펼치기/ });
    expect(pill.className).not.toMatch(/(^|\s)top-/);
    expect(pill.className).toContain("bottom-[calc(4.75rem+env(safe-area-inset-bottom))]");
  });

  it("창 위치 바꾸기는 휴대폰에서도 쓸 수 있다 — 가리는 것이 있으면 옆으로 옮긴다", () => {
    render(<PracticeCoach />);
    act(() => startPractice("basics"));
    const move = screen.getByRole("button", { name: "따라 하기 창을 왼쪽으로 옮기기" });
    expect(move.className.split(/\s+/)).not.toContain("hidden");

    fireEvent.click(move);
    const panel = screen.getByRole("region", { name: "따라 하기: 화면 둘러보기" });
    expect(panel.className.split(/\s+/)).toContain("left-3");
    expect(panel.className.split(/\s+/)).not.toContain("right-3");
  });
});
