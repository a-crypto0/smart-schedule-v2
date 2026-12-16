// src/features/settings/components/account/ResetPasswordDialog.tsx
// 비밀번호 재설정 창 — 확인 단계(확인·취소) → 완료 단계(임시 비밀번호·복사·닫기).
// 재설정·복사는 useAccountManagement가 맡는다. 바탕을 눌러도, Esc로도 닫히지 않는다 — 임시 비밀번호는 닫으면 다시 볼 수 없다.
"use client";
import { useId, useRef } from "react";
import { useModalDialog } from "@/components/ui/useModalDialog";

export interface ResetPasswordState {
  isOpen: boolean;
  selectedUid: string | null;
  selectedName: string | null;
  /** 재설정에 성공하면 받은 임시 비밀번호 — 있으면 완료 단계를 그린다. */
  newPassword: string | null;
  isLoading: boolean;
}

export function ResetPasswordDialog({
  state,
  onConfirm,
  onCopy,
  onClose,
}: {
  state: ResetPasswordState;
  onConfirm: () => void;
  onCopy: () => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalDialog(dialogRef, state.isOpen);
  if (!state.isOpen) return null;
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className="bg-card rounded-2xl shadow-xl border border-border p-6 max-w-sm w-full focus:outline-none">
        {state.newPassword ? (
          <>
            <h3 id={titleId} className="text-lg font-semibold text-foreground mb-4">비밀번호 재설정 완료</h3>
            <p className="text-sm text-muted-foreground mb-4">
              <span className="font-medium text-foreground">{state.selectedName}</span>님의 임시 비밀번호가 생성되었습니다.
            </p>
            <div className="bg-muted rounded-lg p-4 mb-4">
              <p className="text-xs text-muted-foreground mb-1">임시 비밀번호</p>
              <div className="flex items-center gap-2">
                <code className="text-sm font-mono font-bold text-foreground flex-1">
                  {state.newPassword}
                </code>
                <button
                  onClick={onCopy}
                  className="text-xs px-3 py-1.5 bg-primary text-primary-foreground rounded hover:bg-primary/90 transition-colors"
                >
                  복사
                </button>
              </div>
            </div>
            <p className="text-xs text-destructive/70 mb-4">
              ⚠️ 이 비밀번호를 사용자에게 전달하신 후 창을 닫으세요. 사용자는 다음 로그인 시 비밀번호를 직접 변경해야 합니다.
            </p>
            <button
              onClick={onClose}
              className="w-full px-4 py-2.5 bg-primary text-primary-foreground rounded-lg text-sm font-semibold hover:bg-primary/90 transition-colors"
            >
              닫기
            </button>
          </>
        ) : (
          <>
            <h3 id={titleId} className="text-lg font-semibold text-foreground mb-4">비밀번호 재설정</h3>
            <p className="text-sm text-muted-foreground mb-6">
              <span className="font-medium text-foreground">{state.selectedName}</span>님의 비밀번호를 재설정하시겠습니까?
            </p>
            <div className="flex gap-2">
              <button
                onClick={onConfirm}
                disabled={state.isLoading}
                className="flex-1 px-4 py-2.5 bg-primary text-primary-foreground rounded-lg text-sm font-semibold hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {state.isLoading ? "처리 중..." : "확인"}
              </button>
              <button
                onClick={onClose}
                disabled={state.isLoading}
                className="flex-1 px-4 py-2.5 bg-muted text-foreground rounded-lg text-sm font-semibold hover:bg-muted/80 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                취소
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
