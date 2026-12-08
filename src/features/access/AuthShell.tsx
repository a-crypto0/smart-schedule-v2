// src/features/access/AuthShell.tsx
// 로그인·가입·비밀번호 변경 화면의 틀 — 가운데 좁은 칸, (로고) 제목·부제, 카드, 바닥 링크.
// 세 화면이 카드 틀·로고·오류 띠·제출 단추를 각자 복사해 두던 것을 모았다(A6-076). access 슬라이스 안에서만 쓴다.
"use client";
import type { ReactNode } from "react";

/** 로고 아이콘(24×24 stroke path) — 화면마다 다르다. */
export const AUTH_ICONS = {
  /** 클립보드 — 로그인 */
  clipboard: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2",
  /** 사람 추가 — 회원가입 */
  userAdd: "M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z",
} as const;

/**
 * 머리(제목)가 없으면 카드만 그린다(가입 완료 화면). 로고가 있으면 머리 아래 여백이 넓고 부제가 제목에 붙는다 —
 * 로고 없는 비밀번호 변경 화면은 여러 줄 안내라 부제를 조금 띄운다.
 */
export function AuthShell({
  icon,
  title,
  subtitle,
  cardClassName = "",
  footer,
  children,
}: {
  icon?: string;
  title?: string;
  subtitle?: ReactNode;
  cardClassName?: string;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-muted/30 px-4 py-8">
      <div className="w-full max-w-sm">
        {title && (
          <div className={`text-center ${icon ? "mb-8" : "mb-6"}`}>
            {icon && (
              <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-primary shadow-lg mb-4">
                <svg className="w-8 h-8 text-primary-foreground" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={icon} />
                </svg>
              </div>
            )}
            <h1 className="text-2xl font-bold text-foreground">{title}</h1>
            {subtitle && <p className={`text-muted-foreground text-sm ${icon ? "mt-1" : "mt-2"}`}>{subtitle}</p>}
          </div>
        )}

        <div className={`bg-card rounded-2xl shadow-lg border border-border p-8 ${cardClassName}`}>{children}</div>

        {footer && <div className="mt-6 space-y-3 text-center text-sm text-muted-foreground">{footer}</div>}
      </div>
    </div>
  );
}

/** 라벨 + 입력 + 칸 아래 오류 한 칸. 입력은 children으로 받는다(텍스트·비밀번호). */
export function AuthField({ inputId, label, error, children }: { inputId: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={inputId} className="form-label">{label}</label>
      {children}
      {error && <p className="form-error">{error}</p>}
    </div>
  );
}

/** 폼 맨 위의 오류 띠(서버 거부·로그인 실패). */
export function AuthFormError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p className="rounded-lg bg-destructive/10 text-destructive text-sm px-3 py-2.5" role="alert">
      {message}
    </p>
  );
}

/** 폼 맨 위의 안내 띠 — 오류가 아니라 알려 둘 일(로그인이 끝나 이 화면으로 왔다 등). */
export function AuthNotice({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <p className="rounded-lg bg-amber-50 text-amber-900 border border-amber-200 text-sm px-3 py-2.5" role="status">
      {message}
    </p>
  );
}

/** 제출 단추 — 처리 중에는 막히고 돌아가는 표시와 `busyLabel`을 보인다. */
export function AuthSubmitButton({ busy, label, busyLabel }: { busy: boolean; label: string; busyLabel: string }) {
  return (
    <button
      type="submit"
      disabled={busy}
      className="w-full bg-primary text-primary-foreground h-11 rounded-lg text-base font-semibold
                 hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed
                 shadow-sm hover:shadow-md
                 transition-all duration-150 flex items-center justify-center gap-2"
    >
      {busy ? (
        <>
          <div className="w-5 h-5 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin" />
          {busyLabel}
        </>
      ) : (
        label
      )}
    </button>
  );
}
