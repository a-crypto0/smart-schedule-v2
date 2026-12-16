// src/components/ui/useDiscardConfirm.ts
// 입력 중 닫기 확인 — 창·서랍을 바탕 누름·Esc로 닫을 때, 열린 뒤 안에서 입력을 바꿨으면 먼저 묻는다(A6-046).
//
//  - '바꿨다'는 창 안에서 사람이 일으킨 input·change 이벤트다(열 때마다 새로 센다). 화면이 값을 채운 것은 세지 않는다.
//    값을 원래대로 되돌려도 바꾼 것으로 친다 — 한 번 더 묻는 쪽이 안전하다. 단추로만 바꾸는 칸(소속 칩 지우기)은 세지 않는다.
//  - 닫기 단추(×)·취소는 묻지 않는다 — 닫겠다는 뜻이 분명하다. 휴대폰에서 자판을 내리려고 위쪽 바탕을 누르거나
//    Esc를 잘못 눌러 입력이 사라지는 길만 막는다.
//  - `dirty`를 넘기면 이벤트 대신 그 값을 쓴다 — `false`는 묻지 않는다(확인 창의 체크 칸), 저장한 뒤에도 열려 있는 창은
//    남은 입력만 넘긴다(시나리오 만들기 — 만든 뒤 이름 칸이 비면 묻지 않는다).
"use client";
import { useEffect, useRef, type RefObject } from "react";

export const DISCARD_INPUT_MESSAGE = "입력한 내용이 저장되지 않았습니다. 닫을까요?";

/**
 * `open`인 동안 `dialogRef` 안의 입력을 지켜보고, 바탕 누름·Esc에 쓸 닫기 함수를 돌려준다 —
 * `confirmDiscard(onClose)`는 바꾼 입력이 있으면 묻고, 사람이 '확인'을 눌렀을 때만 닫는다.
 */
export function useDiscardConfirm(
  dialogRef: RefObject<HTMLElement | null>,
  open: boolean,
  dirty?: boolean,
): (close: () => void) => void {
  const edited = useRef(false);

  useEffect(() => {
    edited.current = false;
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    const markEdited = () => {
      edited.current = true;
    };
    dialog.addEventListener("input", markEdited);
    dialog.addEventListener("change", markEdited);
    return () => {
      dialog.removeEventListener("input", markEdited);
      dialog.removeEventListener("change", markEdited);
    };
  }, [dialogRef, open]);

  return (close) => {
    const changed = dirty ?? edited.current;
    if (changed && !window.confirm(DISCARD_INPUT_MESSAGE)) return;
    close();
  };
}
