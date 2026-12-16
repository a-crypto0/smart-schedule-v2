// src/components/ui/NumberInput.tsx
// 금액·시간 숫자 입력칸 — 쓰는 동안에도 세 자리마다 쉼표를 보인다(`1,200,000`). 원값은 쉼표 없는 글자로 주고받는다
// (변환 정본 `domain/shared/numberText.ts`) — 부르는 쪽의 상태·검증·저장은 예전 `type="number"`·숫자 칸 그대로다.
// type="number"를 쓰지 않는다: 쉼표를 보일 수 없고, 마우스 휠로 값이 몰래 바뀐다.
"use client";
import type { InputHTMLAttributes, KeyboardEvent } from "react";
import { caretAfterSignificant, groupThousands, sanitizeNumberText } from "@/domain/shared/numberText";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange" | "inputMode"> & {
  /** 쉼표 없는 원값(`"12000"`·`"7.5"`). 빈 글자 = 빈 칸. */
  value: string;
  onChange: (raw: string) => void;
  /** 소수(0.5시간 등)를 받는가 — 기본은 정수(금액). */
  decimals?: boolean;
};

export function NumberInput({ value, onChange, decimals = false, onKeyDown, ...props }: Props) {
  const shown = groupThousands(sanitizeNumberText(value, { decimals }));
  return (
    <input
      type="text"
      inputMode={decimals ? "decimal" : "numeric"}
      autoComplete="off"
      {...props}
      value={shown}
      onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
        // 쉼표 바로 뒤에서 지우면 쉼표 대신 앞 숫자를 지운다 — 쉼표만 지우면 다시 붙어 아무 일도 없는 것처럼 보인다.
        const input = event.currentTarget;
        const at = input.selectionStart;
        if (at !== null && at === input.selectionEnd) {
          if (event.key === "Backspace" && input.value[at - 1] === ",") input.setSelectionRange(at - 1, at - 1);
          if (event.key === "Delete" && input.value[at] === ",") input.setSelectionRange(at + 1, at + 1);
        }
        onKeyDown?.(event);
      }}
      onChange={(event) => {
        // 보이는 값과 커서를 여기서 바로 맞춘다 — 쉼표가 늘거나 줄어도 커서가 끝으로 튀지 않고 친 숫자 뒤에 남는다.
        const input = event.currentTarget;
        const typed = input.value;
        const raw = sanitizeNumberText(typed, { decimals });
        const before = sanitizeNumberText(typed.slice(0, input.selectionStart ?? typed.length), { decimals }).length;
        const formatted = groupThousands(raw);
        input.value = formatted;
        if (document.activeElement === input) {
          const caret = caretAfterSignificant(formatted, before);
          input.setSelectionRange(caret, caret);
        }
        onChange(raw);
      }}
    />
  );
}
