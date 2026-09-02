// src/components/ui/Pagination.tsx
"use client";
import { clsx } from "clsx";
import { pageTokens } from "@/domain/shared/pagination";

/**
 * 목록 페이지 이동 줄 — 설정의 대상자·계정 목록이 쓴다.
 *
 * 고령 사용자를 고려해 버튼은 44px(min-h-11) 이상이고, 현재 위치를 숫자로도 말해준다
 * ("3 / 7 페이지"). 페이지가 1개뿐이면 아무것도 그리지 않는다 — 20명 이하인 센터에서
 * 쓸모없는 줄이 생기지 않게.
 */
export function Pagination({
  page,
  pageCount,
  onChange,
  className,
  label = "목록 페이지",
}: {
  page: number;
  pageCount: number;
  onChange: (page: number) => void;
  className?: string;
  label?: string;
}) {
  if (pageCount <= 1) return null;
  const go = (next: number) => onChange(Math.min(Math.max(next, 1), pageCount));

  return (
    <nav
      aria-label={label}
      className={clsx("mt-3 flex flex-wrap items-center justify-center gap-1.5", className)}
    >
      <PageButton onClick={() => go(page - 1)} disabled={page <= 1} ariaLabel="이전 페이지">
        ‹ 이전
      </PageButton>

      {pageTokens(page, pageCount).map((token, index) =>
        token === "gap" ? (
          <span key={`gap-${index}`} aria-hidden className="px-1 text-sm text-muted-foreground">…</span>
        ) : (
          <PageButton
            key={token}
            onClick={() => go(token)}
            active={token === page}
            ariaLabel={`${token}페이지`}
            ariaCurrent={token === page}
          >
            {token}
          </PageButton>
        ),
      )}

      <PageButton onClick={() => go(page + 1)} disabled={page >= pageCount} ariaLabel="다음 페이지">
        다음 ›
      </PageButton>

      <span className="ml-1 text-xs text-muted-foreground">{page} / {pageCount} 페이지</span>
    </nav>
  );
}

function PageButton({
  children,
  onClick,
  disabled = false,
  active = false,
  ariaLabel,
  ariaCurrent = false,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  ariaLabel: string;
  ariaCurrent?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-current={ariaCurrent ? "page" : undefined}
      className={clsx(
        "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border px-3 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
        disabled && "opacity-40 pointer-events-none",
      )}
    >
      {children}
    </button>
  );
}
