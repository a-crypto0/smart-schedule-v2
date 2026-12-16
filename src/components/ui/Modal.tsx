// src/components/ui/Modal.tsx
// 입력·확인 창 한 벌 — 바탕 누름·Esc·닫기 단추로 닫고, 포커스·Tab·뒤 화면 스크롤은 `useModalDialog`가 맡는다.
// 바탕 누름·Esc는 안에서 입력을 바꿨으면 먼저 묻는다(`useDiscardConfirm`) — 닫기 단추는 묻지 않는다.
"use client";
import { useId, useRef } from "react";
import { useDiscardConfirm } from "@/components/ui/useDiscardConfirm";
import { useModalDialog } from "@/components/ui/useModalDialog";

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  /** 바탕 누름·Esc 전에 물을지 — 없으면 창 안의 입력 이벤트로 판단, `false`는 묻지 않는다(확인 창의 체크 칸). */
  dirty?: boolean;
}

export function Modal({ isOpen, onClose, title, children, dirty }: ModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const confirmDiscard = useDiscardConfirm(dialogRef, isOpen, dirty);
  const dismiss = () => confirmDiscard(onClose);
  useModalDialog(dialogRef, isOpen, { onEscape: dismiss });

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/40" onClick={dismiss} />
      {/* Mobile: bottom sheet / Desktop: centered modal */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative z-10 w-full sm:max-w-md sm:rounded-xl rounded-t-2xl bg-card shadow-xl mx-0 sm:mx-4 focus:outline-none"
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <h2 id={titleId} className="text-base font-semibold text-foreground">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="w-11 h-11 -mr-3 flex items-center justify-center rounded-lg text-muted-foreground
                       hover:text-foreground hover:bg-muted transition-colors text-xl leading-none
                       focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
          >
            &times;
          </button>
        </div>
        <div className="px-5 py-4 max-h-[80dvh] overflow-y-auto pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-4">
          {children}
        </div>
      </div>
    </div>
  );
}
