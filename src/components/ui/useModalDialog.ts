// src/components/ui/useModalDialog.ts
// 화면을 덮는 창(aria-modal) 한 벌의 키보드·포커스·스크롤 처리. `Modal`과 직접 그린 창이 함께 쓴다.
//
//  - 열면 포커스를 창 안으로 옮긴다 — 창 자체(tabIndex={-1})에. 첫 입력칸으로 옮기지 않는 이유: 휴대폰에서 자판이
//    저절로 올라와 창을 가린다. 안의 칸이 autoFocus로 이미 포커스를 가졌으면 그대로 둔다.
//  - Tab·Shift+Tab은 창 안을 돈다(끝에서 처음으로). 창 밖(따라 하기 창 등)을 마우스로 누른 뒤의 Tab도 창으로 돌아온다.
//  - 닫으면 열기 직전 포커스(연 단추)로 돌려보낸다 — 그 단추가 사라졌으면 아래 창, 없으면 그대로.
//  - 열려 있는 동안 뒤 화면(문서)이 스크롤되지 않는다. 스크롤 막대가 사라진 폭만큼 오른쪽을 채워 화면이 옆으로 밀리지 않게 한다.
//  - 창이 겹치면(창 안에서 또 창) 맨 위 창만 Esc·Tab을 받고, 스크롤 잠금은 마지막 창이 닫힐 때 풀린다.
//  - `onEscape`가 없으면 Esc로 닫지 않는다 — 임시 비밀번호 창처럼 잘못 닫으면 다시 볼 수 없는 창.
"use client";
import { useEffect, useRef, type RefObject } from "react";

interface ModalDialogOptions {
  onEscape?: () => void;
}

const FOCUSABLE = [
  "a[href]",
  "area[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type=hidden])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "iframe",
  "[contenteditable=true]",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

/** 열린 창 — 마지막이 맨 위. */
const openDialogs: HTMLElement[] = [];
let savedBodyStyle: { overflow: string; paddingRight: string } | null = null;

function lockScroll() {
  const body = document.body;
  savedBodyStyle = { overflow: body.style.overflow, paddingRight: body.style.paddingRight };
  const scrollbar = window.innerWidth - document.documentElement.clientWidth;
  body.style.overflow = "hidden";
  if (scrollbar > 0) body.style.paddingRight = `${scrollbar}px`;
}

function unlockScroll() {
  if (!savedBodyStyle) return;
  document.body.style.overflow = savedBodyStyle.overflow;
  document.body.style.paddingRight = savedBodyStyle.paddingRight;
  savedBodyStyle = null;
}

// 화면 크기에 따라 감춘 칸(`hidden md:flex`)은 건너뛴다. checkVisibility가 없는 브라우저(옛 Safari)·jsdom은 다 보이는 것으로 친다.
function focusablesIn(dialog: HTMLElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (element) => !element.closest("[inert]") && (typeof element.checkVisibility !== "function" || element.checkVisibility()),
  );
}

/** 지금 포커스를 가진 요소 — 아무것도 없을 때의 body는 돌려보낼 곳이 아니라 뺀다. */
function focusedElement(): HTMLElement | null {
  const active = document.activeElement;
  return active instanceof HTMLElement && active !== document.body ? active : null;
}

function focusQuietly(element: HTMLElement) {
  element.focus({ preventScroll: true });
}

/**
 * `open`인 동안 `dialogRef`의 창을 화면을 덮는 창으로 다룬다. 창 요소에는 `tabIndex={-1}`을 준다(처음 포커스가 간다).
 * `onEscape`는 매번 새 함수여도 된다 — 늘 마지막 것을 부르고, 그 때문에 다시 구독하지 않는다.
 */
export function useModalDialog(
  dialogRef: RefObject<HTMLElement | null>,
  open: boolean,
  { onEscape }: ModalDialogOptions = {},
): void {
  const latestEscape = useRef(onEscape);
  useEffect(() => {
    latestEscape.current = onEscape;
  });

  // 연 단추는 그리는 중에 잡는다 — 효과가 돌 때는 안의 autoFocus 칸이 이미 포커스를 가져가 있다.
  const opener = useRef<HTMLElement | null>(null);
  if (open && !opener.current && typeof document !== "undefined") opener.current = focusedElement();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    const active = focusedElement();
    // 연 것이 메뉴 항목이면 그리는 사이 메뉴와 함께 사라졌다 — 그때는 지금 포커스(메뉴가 돌려준 메뉴 단추)로 돌아간다.
    const capturedOpener = opener.current?.isConnected ? opener.current : null;
    const returnTo = capturedOpener ?? (active && !dialog.contains(active) ? active : null);
    if (openDialogs.length === 0) lockScroll();
    // 함께 처음 그려진 겹친 창은 안쪽 효과가 먼저 돈다 — 품은 창 아래에 끼워 안쪽이 맨 위로 남게 한다.
    const below = openDialogs.findIndex((other) => dialog.contains(other));
    if (below === -1) openDialogs.push(dialog);
    else openDialogs.splice(below, 0, dialog);
    if (!dialog.contains(document.activeElement)) focusQuietly(dialog);

    const onKeyDown = (event: KeyboardEvent) => {
      if (openDialogs[openDialogs.length - 1] !== dialog) return;
      if (event.key === "Escape") {
        // 한글 조합 중의 Esc는 조합을 취소하는 키다 — 창을 닫아 입력을 잃게 하지 않는다.
        if (!event.isComposing) latestEscape.current?.();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusablesIn(dialog);
      const current = document.activeElement;
      const inside = current instanceof Node && dialog.contains(current);
      if (items.length === 0) {
        event.preventDefault();
        focusQuietly(dialog);
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey ? !inside || current === first || current === dialog : !inside || current === last) {
        event.preventDefault();
        focusQuietly(event.shiftKey ? last : first);
      }
    };
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      const index = openDialogs.lastIndexOf(dialog);
      if (index !== -1) openDialogs.splice(index, 1);
      if (openDialogs.length === 0) unlockScroll();
      opener.current = null;
      // 그사이 다른 곳(닫은 뒤 화면이 고른 칸)으로 옮긴 포커스는 빼앗지 않는다.
      const now = document.activeElement;
      const lost = !now || now === document.body || !now.isConnected || dialog.contains(now);
      if (!lost) return;
      if (returnTo?.isConnected) focusQuietly(returnTo);
      else if (openDialogs.length > 0) focusQuietly(openDialogs[openDialogs.length - 1]);
    };
  }, [dialogRef, open]);
}
