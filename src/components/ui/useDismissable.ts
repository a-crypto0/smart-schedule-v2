// src/components/ui/useDismissable.ts
// "바깥을 누르면 닫기"(+ 선택: 바깥 터치·Esc) 한 벌. 팝오버·드롭다운·칸 메뉴가 같은 효과를 각자 복사해 두던 것을 모았다(A6-072).
//
// 복사본마다 듣는 이벤트가 달랐고, 그 차이를 그대로 옵션으로 둔다 — 하나로 맞추면 동작이 바뀐다.
//  - 바깥 mousedown은 늘 듣는다.
//  - `touch`: 바깥 touchstart에도 닫는다. iOS는 누를 수 없는 곳을 탭하면 mousedown을 만들지 않는다
//    (글자 크기 메뉴·자유 문구 도움말이 켠다).
//  - `escape`: 문서의 Esc로 닫는다. 검색 콤보박스는 입력의 키 처리가 Esc를 맡으므로 끈다.
"use client";
import { useEffect, useRef, type RefObject } from "react";

interface DismissOptions {
  touch?: boolean;
  escape?: boolean;
}

/**
 * `open`인 동안 `ref` 바깥 누름(·옵션 이벤트)에 `onDismiss`를 부른다. 닫혀 있으면 아무것도 듣지 않는다.
 * `onDismiss`는 매번 새 함수여도 된다 — 늘 마지막으로 받은 것을 부르고, 그 때문에 다시 구독하지 않는다.
 */
export function useDismissable(
  ref: RefObject<HTMLElement | null>,
  open: boolean,
  onDismiss: () => void,
  { touch = false, escape = false }: DismissOptions = {},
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
    if (touch) document.addEventListener("touchstart", onOutside);
    if (escape) document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      if (touch) document.removeEventListener("touchstart", onOutside);
      if (escape) document.removeEventListener("keydown", onKeyDown);
    };
  }, [ref, open, touch, escape]);
}
