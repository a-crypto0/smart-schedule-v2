// src/features/settings/components/client/SummaryRow.tsx
// 대상자 편집의 한 줄 — 이름(서비스 색 점)·요약·'수정' 단추. 누르면 그 자리에서 칸이 펼쳐지고 '완료'로 접는다(사용자 결정 2026-12-17).
// 접어도 입력은 폼에 남는다 — 저장은 아래 저장 줄이 한 번에 한다. 고친 묶음은 '고침', 오류가 있는 묶음은 '확인 필요'를 붙인다.
"use client";
import { useId, type ReactNode } from "react";
import { ServiceDot } from "@/features/settings/components/client/limitInputs";

export function SummaryRow({
  label,
  service,
  summary,
  open,
  onToggle,
  changed = false,
  hasError = false,
  openLabel = "완료",
  children,
}: {
  label: string;
  /** 서비스 색 점 — 서비스 묶음만. */
  service?: string;
  summary: ReactNode;
  open: boolean;
  /** 없으면 읽기 전용 줄(단추 없음). */
  onToggle?: () => void;
  changed?: boolean;
  hasError?: boolean;
  /** 펼친 동안 단추 이름 — 따로 저장하는 이름 줄은 '취소'. */
  openLabel?: string;
  children?: ReactNode;
}) {
  const panelId = useId();
  return (
    <div data-section={label} className={open ? "my-1 rounded-lg border border-primary/40 bg-primary/[0.03]" : "border-b border-border last:border-b-0"}>
      {/* 휴대폰은 이름·단추 한 줄, 요약은 그 아래 온 폭 — 세 칸으로 두면 요약 칸이 낱말마다 꺾인다. */}
      <div className="grid grid-cols-[1fr_auto] items-start gap-x-3 gap-y-0.5 px-3 py-2.5 sm:grid-cols-[6rem_1fr_auto]">
        <span className="flex items-center gap-1.5 pt-0.5 text-sm font-medium text-foreground">
          {service && <ServiceDot service={service} />}
          {label}
        </span>
        <div className="col-span-2 row-start-2 min-w-0 text-sm leading-relaxed text-foreground sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:pt-0.5">
          {summary}
          {changed && <span className="ml-2 inline-block rounded bg-warning/10 px-1.5 text-[11px] font-medium text-warning">고침</span>}
          {hasError && <span className="ml-2 inline-block rounded bg-destructive/10 px-1.5 text-[11px] font-medium text-destructive">확인 필요</span>}
        </div>
        {onToggle && (
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-controls={open ? panelId : undefined}
            aria-label={`${label} ${open ? openLabel : "수정"}`}
            className="col-start-2 row-start-1 shrink-0 justify-self-end rounded-md px-2 py-0.5 text-sm font-medium text-primary hover:bg-primary/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 sm:col-start-3"
          >
            {open ? openLabel : "수정"}
          </button>
        )}
      </div>
      {open && (
        <div id={panelId} role="region" aria-label={`${label} 수정`} className="space-y-3 border-t border-primary/20 px-3 pb-4 pt-3">
          {children}
        </div>
      )}
    </div>
  );
}

/**
 * 요약 조각을 ' · '로 잇는다. `emphasize`면 첫 조각의 머리(괄호 앞 — '월 140h (복지부 120 + 서울시 20)'의 '월 140h')를 굵게 —
 * 서비스 줄은 한도가 먼저 눈에 들어와야 한다. 경고(담당자 없음 등)는 주황, 값 없음은 흐리게.
 */
export function SummaryText({ parts, tone = "normal", emphasize = false }: {
  parts: string[];
  tone?: "normal" | "warning" | "muted";
  emphasize?: boolean;
}) {
  const [first = "", ...rest] = parts;
  const paren = first.indexOf(" (");
  const head = paren > 0 ? first.slice(0, paren) : first;
  const color = tone === "warning" ? "text-warning" : tone === "muted" ? "text-muted-foreground" : "";
  return (
    <span className={color}>
      <span className={emphasize && tone === "normal" ? "font-semibold" : ""}>{head}</span>
      {paren > 0 && first.slice(paren)}
      {rest.length > 0 && ` · ${rest.join(" · ")}`}
    </span>
  );
}
