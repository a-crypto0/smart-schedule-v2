// src/components/ui/NumberInput.test.tsx
// @vitest-environment jsdom
// 금액 칸은 쓰는 동안 쉼표를 보이고, 부르는 쪽에는 쉼표 없는 원값을 준다.
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { NumberInput } from "@/components/ui/NumberInput";

function Harness({ initial = "", decimals = false, onRaw }: { initial?: string; decimals?: boolean; onRaw?: (raw: string) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <NumberInput
      aria-label="금액"
      value={value}
      decimals={decimals}
      onChange={(raw) => {
        setValue(raw);
        onRaw?.(raw);
      }}
    />
  );
}

const input = () => screen.getByLabelText("금액") as HTMLInputElement;

describe("NumberInput", () => {
  it("처음 값부터 쉼표로 보인다", () => {
    render(<Harness initial="1200000" />);
    expect(input().value).toBe("1,200,000");
  });

  it("친 글자에서 숫자만 원값으로 넘기고 쉼표로 보인다", () => {
    const onRaw = vi.fn();
    render(<Harness onRaw={onRaw} />);
    fireEvent.change(input(), { target: { value: "12000원" } });
    expect(onRaw).toHaveBeenLastCalledWith("12000");
    expect(input().value).toBe("12,000");
  });

  it("소수 칸은 마침표를 받는다", () => {
    const onRaw = vi.fn();
    render(<Harness decimals onRaw={onRaw} />);
    fireEvent.change(input(), { target: { value: "1234.5" } });
    expect(onRaw).toHaveBeenLastCalledWith("1234.5");
    expect(input().value).toBe("1,234.5");
  });

  it("비우면 빈 원값을 넘긴다", () => {
    const onRaw = vi.fn();
    render(<Harness initial="5000" onRaw={onRaw} />);
    fireEvent.change(input(), { target: { value: "" } });
    expect(onRaw).toHaveBeenLastCalledWith("");
    expect(input().value).toBe("");
  });

  it("가운데에 숫자를 넣어도 커서가 그 숫자 뒤에 남는다", () => {
    render(<Harness initial="12000" />);
    const el = input();
    el.focus();
    // "1,2|000"에 5를 넣으면 "1,25000"이 되고 쉼표가 옮겨 "125,000" — 커서는 5 뒤(3)에 있다.
    // 값은 원형 setter로 넣는다(React의 값 추적을 건너뛰어 바뀐 것으로 보게) — 그래야 커서 위치를 친 자리로 둘 수 있다.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, "1,25000");
    el.setSelectionRange(4, 4);
    fireEvent.input(el);
    expect(el.value).toBe("125,000");
    expect(el.selectionStart).toBe(3);
  });

  it("쉼표 바로 뒤에서 지우면 커서를 쉼표 앞으로 옮겨 숫자를 지우게 한다", () => {
    render(<Harness initial="12000" />);
    const el = input();
    el.focus();
    el.setSelectionRange(3, 3); // "12,|000"
    fireEvent.keyDown(el, { key: "Backspace" });
    expect(el.selectionStart).toBe(2);
  });
});
