// src/features/calendar/CalendarViewSwitch.test.tsx
// @vitest-environment jsdom
// 모바일은 월⇄목록을 버튼 하나로 오간다 — 라벨이 "지금 화면"이 아니라 "누르면 바뀔 화면"을
// 보여줘야 헷갈리지 않는다. 데스크톱 3버튼 그룹은 그대로 유지된다.
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CalendarViewSwitch } from "@/features/calendar/CalendarViewSwitch";

describe("CalendarViewSwitch — 모바일 단일 토글", () => {
  it("월 화면이면 버튼은 '목록'을 보여주고 누르면 목록으로 바뀐다", () => {
    const onChange = vi.fn();
    render(<CalendarViewSwitch value="month" onChange={onChange} isWorkerOnly={false} />);
    const toggle = screen.getAllByRole("button", { name: "목록" })[0];
    toggle.click();
    expect(onChange).toHaveBeenCalledWith("agenda");
  });

  it("목록 화면이면 버튼은 '월'을 보여주고 누르면 월로 바뀐다", () => {
    const onChange = vi.fn();
    render(<CalendarViewSwitch value="agenda" onChange={onChange} isWorkerOnly={false} />);
    const toggle = screen.getAllByRole("button", { name: "월" })[0];
    toggle.click();
    expect(onChange).toHaveBeenCalledWith("month");
  });

  it("표 화면일 때도 목록⇄월 두 상태만 오간다(표는 모바일 토글에 없다)", () => {
    const onChange = vi.fn();
    render(<CalendarViewSwitch value="matrix" onChange={onChange} isWorkerOnly={false} />);
    const toggle = screen.getAllByRole("button", { name: "목록" })[0];
    toggle.click();
    expect(onChange).toHaveBeenCalledWith("agenda");
  });

  it("데스크톱 그룹에는 표 버튼이 남아 있고, 지원인력에게는 빠진다(모바일 토글에는 애초에 없다)", () => {
    const onChange = vi.fn();
    const { rerender } = render(<CalendarViewSwitch value="month" onChange={onChange} isWorkerOnly={false} />);
    expect(screen.getByRole("button", { name: "표" })).toBeTruthy();

    rerender(<CalendarViewSwitch value="month" onChange={onChange} isWorkerOnly />);
    expect(screen.queryByRole("button", { name: "표" })).toBeNull();
  });
});
