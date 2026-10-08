// @vitest-environment jsdom
// src/components/ui/TimeInput.test.tsx
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TimeInput, parseTimeInput } from "@/components/ui/TimeInput";

describe("parseTimeInput", () => {
  it.each([
    ["9", "09:00"],
    ["09", "09:00"],
    ["930", "09:30"],
    ["0930", "09:30"],
    ["1830", "18:30"],
    ["18:30", "18:30"],
    ["9:05", "09:05"],
    [" 0:00 ", "00:00"],
    ["23:59", "23:59"],
  ])("%s → %s", (raw, expected) => {
    expect(parseTimeInput(raw)).toBe(expected);
  });

  it.each(["", "abc", "25", "2400", "24:00", "12:60", "12:3", "1:2:3", "오후 3시"])("%s는 거부한다", (raw) => {
    expect(parseTimeInput(raw)).toBeNull();
  });

  it("allowEndOfDay면 24:00만 추가로 허용한다", () => {
    expect(parseTimeInput("24:00", true)).toBe("24:00");
    expect(parseTimeInput("2400", true)).toBe("24:00");
    expect(parseTimeInput("24:30", true)).toBeNull();
  });
});

describe("TimeInput", () => {
  it("24시간제로 표시하고 입력을 HH:MM으로 넘긴다", () => {
    const onChange = vi.fn();
    render(<TimeInput aria-label="시작" value="18:00" onChange={onChange} />);
    const input = screen.getByLabelText("시작") as HTMLInputElement;
    expect(input.value).toBe("18:00");

    fireEvent.change(input, { target: { value: "1930" } });
    expect(onChange).toHaveBeenLastCalledWith("19:30");
    fireEvent.blur(input);
    expect(input.value).toBe("19:30");
  });

  it("틀린 입력은 빈 값으로 넘기고 글자는 그대로 둔다", () => {
    const onChange = vi.fn();
    render(<TimeInput aria-label="시작" value="09:00" onChange={onChange} />);
    const input = screen.getByLabelText("시작") as HTMLInputElement;

    fireEvent.change(input, { target: { value: "25" } });
    expect(onChange).toHaveBeenLastCalledWith("");
    fireEvent.blur(input);
    expect(input.value).toBe("25");
  });

  it("바깥에서 값이 바뀌면 따라간다", () => {
    const { rerender } = render(<TimeInput aria-label="시작" value="09:00" onChange={() => {}} />);
    rerender(<TimeInput aria-label="시작" value="21:00" onChange={() => {}} />);
    expect((screen.getByLabelText("시작") as HTMLInputElement).value).toBe("21:00");
  });

  it("시계 선택기에서 고른 값을 24시간제 칸에 옮긴다", () => {
    const onChange = vi.fn();
    render(<TimeInput aria-label="시작" value="09:00" onChange={onChange} />);
    const picker = screen.getByLabelText("시계에서 시각 고르기") as HTMLInputElement;
    expect(picker.type).toBe("time");
    expect(picker.value).toBe("09:00");

    fireEvent.change(picker, { target: { value: "21:30" } });
    expect(onChange).toHaveBeenLastCalledWith("21:30");
    expect((screen.getByLabelText("시작") as HTMLInputElement).value).toBe("21:30");
  });

  it("비활성이면 시계 선택기도 막는다", () => {
    render(<TimeInput aria-label="시작" value="09:00" onChange={() => {}} disabled />);
    expect((screen.getByLabelText("시계에서 시각 고르기") as HTMLInputElement).disabled).toBe(true);
  });
});
