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
});
