// src/components/ui/useDismissable.ts
// "바깥을 누르면 닫기"(+ 선택: Esc) 한 벌. 팝오버·드롭다운·칸 메뉴가 같은 효과를 각자 복사해 두던 것을 모았다(A6-072).
//
//  - 바깥 mousedown과 바깥 touchstart를 **늘** 듣는다. iPhone(iOS Safari)은 누를 수 없는 곳(빈 바탕·글자)을
//    탭하면 mousedown을 만들지 않아, mousedown만 듣던 메뉴는 바깥을 눌러도 닫히지 않았다.
//    모든 호출부가 바깥 터치로 닫히게 했다(사용자 결정 2026-11-18 — 예전에는 글자 크기 메뉴·자유 문구 도움말만 켰다).
//    pointerdown 대신 touchstart인 이유: Pointer Events가 없는 옛 iOS(12 이하)에서도 닫히게.
//    탭 한 번에 touchstart와 mousedown이 둘 다 올 수 있어 `onDismiss`는 두 번 불려도 같은 결과여야 한다(닫힘 상태로 바꾸기).
//  - 안쪽 누름은 닫지 않는다 — 안의 단추는 그대로 눌린다.
//  - `escape`: 문서의 Esc로 닫는다. 검색 콤보박스는 입력의 키 처리가 Esc를 맡으므로 끈다.
"use client";
import { useEffect, useRef, type RefObject } from "react";

interface DismissOptions {
  escape?: boolean;
}

/**
 * `open`인 동안 `ref` 바깥 누름(마우스·터치)에 `onDismiss`를 부른다. 닫혀 있으면 아무것도 듣지 않는다.
 * `onDismiss`는 매번 새 함수여도 된다 — 늘 마지막으로 받은 것을 부르고, 그 때문에 다시 구독하지 않는다.
 */
export function useDismissable(
  ref: RefObject<HTMLElement | null>,
  open: boolean,
  onDismiss: () => void,
  { escape = false }: DismissOptions = {},
): void {
  const latest = useRef(onDismiss);
  useEffect(() => {
    latest.current = onDismiss;
  });

  useEffect(() => {
    if (!open) return;
    const onOutside = (event: Event) => {
      if (ref.current && !ref.current.contains(event.target as Node)) latest.current();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") latest.current();
    };
    document.addEventListener("mousedown", onOutside);
    // 화면 끌기(스크롤)를 막지 않는다 — 기본 동작을 취소하지 않으므로 passive.
    document.addEventListener("touchstart", onOutside, { passive: true });
    if (escape) document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("touchstart", onOutside);
      if (escape) document.removeEventListener("keydown", onKeyDown);
    };
  }, [ref, open, escape]);
}
