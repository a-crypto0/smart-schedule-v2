// src/components/ui/Drawer.tsx
// 오른쪽에서 밀려 나오는 서랍 패널 한 벌 — 일괄 작업·자동 생성·패턴·바우처·시나리오·주거코치 근무표 가져오기 등(A5-041).
// 바탕(PanelBackdrop)·제목·44px 닫기 단추를 그리고, 포커스·Tab·Esc·뒤 화면 스크롤은 `useModalDialog`가 맡는다 — 화면을 덮는 창과 같다.
//
// 바탕 누름·Esc는 안에서 입력을 바꿨으면 먼저 묻는다(`useDiscardConfirm`) — 닫기 단추(×)·취소는 묻지 않는다.
//
// ⚠️ `busy`(저장 중)인 동안은 바탕·×·Esc로 닫지 않는다. 닫으면 저장은 계속되는데 결과·'먼저 보낸 N건' 안내가 함께 사라진다.
//    읽기만 하는 동안(검증 조회·불러오기·AI 생성)은 busy로 넘기지 않는다 — 걸린 조회 때문에 서랍이 닫히지 않으면 안 된다.
"use client";
import { useId, useRef, type ReactNode } from "react";
import { PanelBackdrop } from "@/components/ui/PanelBackdrop";
import { useDiscardConfirm } from "@/components/ui/useDiscardConfirm";
import { useModalDialog } from "@/components/ui/useModalDialog";

interface DrawerProps {
  title: ReactNode;
  /** 바탕의 이름(스크린리더) — "○○ 패널 닫기". 닫기 단추는 "닫기"다. */
  backdropLabel: string;
  onClose: () => void;
  /** 저장 중 — 바탕·×·Esc로 닫지 않는다. 패널의 '취소' 단추도 함께 막는다. */
  busy?: boolean;
  /** 바탕 누름·Esc 전에 물을지 — 없으면 서랍 안의 입력 이벤트로 판단(`useDiscardConfirm`). */
  dirty?: boolean;
  /** 폭 — `w-80 max-w-[90vw]` 꼴 */
  widthClassName: string;
  /** 본문(`flex-1 overflow-y-auto`)과 아래 단추 줄 */
  children: ReactNode;
}

export function Drawer({ title, backdropLabel, onClose, busy = false, dirty, widthClassName, children }: DrawerProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const confirmDiscard = useDiscardConfirm(dialogRef, true, dirty);
  const close = () => {
    if (!busy) onClose();
  };
  const dismiss = () => {
    if (!busy) confirmDiscard(onClose);
  };
  useModalDialog(dialogRef, true, { onEscape: dismiss });

  return (
    <>
      <PanelBackdrop label={backdropLabel} onClick={dismiss} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`no-print fixed inset-y-0 right-0 z-40 flex flex-col border-l border-border bg-card shadow-2xl focus:outline-none ${widthClassName}`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
          <h3 id={titleId} className="text-sm font-semibold text-foreground">{title}</h3>
          <button
            type="button"
            onClick={close}
            disabled={busy}
            aria-label="닫기"
            className="-mr-2 flex size-11 shrink-0 items-center justify-center rounded-lg text-lg leading-none text-muted-foreground
                       transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40
                       focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            &times;
          </button>
        </div>
        {children}
      </div>
    </>
  );
}
