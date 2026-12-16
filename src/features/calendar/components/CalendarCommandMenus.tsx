// src/features/calendar/components/CalendarCommandMenus.tsx
// 근무표 상단의 펼침 메뉴들 — 목적별로 나눈다.
//
// 예전에는 "더보기" 하나에 일괄 작업·모드 스위치·내보내기·삭제 12개가 섞여 있었다. 이름만
// 보고는 어디 있는지 알 수 없었고, 복사 모드·범위 선택은 켜졌는지 달력에서 보이지 않았다.
// 지금은 여러 건을 만드는 것(이달 채우기), 인쇄·저장, 드물거나 위험한 것(⋯)으로 나누고
// 모드 스위치는 메뉴 밖 토글로 꺼냈다(CalendarCommandBar).
"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { CalendarMenuItem } from "@/features/calendar/CalendarMenuItem";
import { settingsHref } from "@/features/settings/navigation";

export type CalendarPrintFormat = "calendar" | "legacy";

export const PRINT_FORMAT_LABELS: Record<CalendarPrintFormat, string> = {
  calendar: "현재 달력 인쇄",
  legacy: "엑셀식 근무표 인쇄",
};

const PRINT_FORMAT_STORAGE_KEY = "calendarPrintFormat";

/** 인쇄 버튼을 누르면 마지막에 쓴 형식으로 바로 인쇄한다 — 매달 같은 형식을 쓰는 사람이 대부분이다. */
export function usePrintFormat(): [CalendarPrintFormat, (format: CalendarPrintFormat) => void] {
  const [format, setFormat] = useState<CalendarPrintFormat>("calendar");
  // 저장값 복원은 mount 후에 — 하이드레이션 불일치 방지.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(PRINT_FORMAT_STORAGE_KEY);
      if (saved === "calendar" || saved === "legacy") setFormat(saved);
    } catch { /* storage 불가 환경 무시 */ }
  }, []);
  const remember = (next: CalendarPrintFormat) => {
    setFormat(next);
    try { localStorage.setItem(PRINT_FORMAT_STORAGE_KEY, next); } catch { /* storage 불가 환경 무시 */ }
  };
  return [format, remember];
}

export const COMMAND_ICON_PATHS = {
  plus: "M12 4v16m8-8H4",
  fill: "M4 6h16M4 12h10M4 18h7m9-4v6m-3-3h6",
  undo: "M3 10h10a5 5 0 010 10h-3M3 10l4-4M3 10l4 4",
  range: "M4 4h6v6H4V4zm10 0h6v6h-6V4zM4 14h6v6H4v-6zm10 0h6v6h-6v-6z",
  print: "M7 17H5a2 2 0 01-2-2v-4a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2h-2M7 13h10v8H7v-8zm2-9h6v5H9V4z",
  legacy: "M3 4h18v16H3V4zm0 5h18M8 4v16m5-11v11m4-11v11",
  download: "M12 4v12m0 0l-4-4m4 4l4-4M4 20h16",
  summary: "M5 21V11h4v10H5zm6 0V7h4v14h-4zm6 0V3h4v18h-4z",
  today: "M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z",
  menu: "M4 6h16M4 12h16M4 18h16",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  copy: "M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z",
  pattern: "M4 5h16v4H4V5zm0 8h8v7H4v-7zm12 0h4v7h-4v-7z",
  upload: "M12 16V4m0 0L8 8m4-4l4 4M4 20h16",
  voucher: "M9 7h6m-6 4h6m-6 4h4M5 3h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2z",
  auto: "M13 10V3L4 14h7v7l9-11h-7z",
  scenario: "M8 7h12M8 7l4-4M8 7l4 4m8 6H8m12 0l-4-4m4 4l-4 4",
  trash: "M19 7l-1 14H6L5 7m5 4v6m4-6v6m1-10V4H9v3M4 7h16",
  chevron: "M19 9l-7 7-7-7",
} as const;

export function CommandIcon({ name, className = "size-4" }: { name: keyof typeof COMMAND_ICON_PATHS; className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={name === "more" ? 3 : 2} d={COMMAND_ICON_PATHS[name]} />
    </svg>
  );
}

/** 펼친 메뉴 — 바깥을 누르면 닫힌다. `align`은 버튼 기준 어느 쪽 가장자리에 맞출지. */
export function CommandMenu({
  label,
  align,
  width,
  onClose,
  children,
}: {
  label: string;
  align: "left" | "right";
  width: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  // 고른 항목은 메뉴와 함께 사라져 포커스가 문서 맨 앞으로 간다 — 메뉴를 연 단추로 돌려보낸다. 그 항목이 연 서랍·창도
  // 닫으면 이 단추로 돌아온다(useModalDialog). 항목이 다른 칸으로 옮긴 포커스는 빼앗지 않는다.
  useEffect(() => {
    const active = document.activeElement;
    const trigger = active instanceof HTMLElement && active !== document.body ? active : null;
    return () => {
      const now = document.activeElement;
      const lost = !now || now === document.body || !now.isConnected;
      if (lost && trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  return (
    <>
      <button type="button" className="fixed inset-0 z-40 cursor-default" aria-label={`${label} 닫기`} onClick={onClose} />
      <div
        role="menu"
        aria-label={label}
        className={`absolute top-full z-50 mt-1 ${width} max-w-[calc(100vw-1.5rem)] rounded-2xl border border-border bg-popover p-1.5 shadow-lg ${align === "left" ? "left-0" : "right-0"}`}
      >
        {children}
      </div>
    </>
  );
}

export function MenuSectionLabel({ children }: { children: ReactNode }) {
  return <p className="px-3 pb-0.5 pt-1.5 text-xs font-semibold text-muted-foreground">{children}</p>;
}

/** 제목 + 한 줄 설명이 붙은 메뉴 항목 — 이달 채우기처럼 이름만으로는 차이를 알기 어려운 것에 쓴다. */
function DescribedMenuItem({
  icon,
  label,
  description,
  onClick,
  destructive = false,
}: {
  icon: keyof typeof COMMAND_ICON_PATHS;
  label: string;
  description: string;
  onClick: () => void;
  destructive?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={`flex w-full items-start gap-3 rounded-xl px-3 py-2 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${destructive ? "hover:bg-destructive/10" : "hover:bg-muted"}`}
    >
      <span className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg ${destructive ? "bg-destructive/10 text-destructive" : "bg-accent text-primary"}`}>
        <CommandIcon name={icon} />
      </span>
      <span className="min-w-0">
        <span className={`block text-sm font-semibold ${destructive ? "text-destructive" : "text-foreground"}`}>{label}</span>
        <span className="block text-xs leading-snug text-muted-foreground">{description}</span>
      </span>
    </button>
  );
}

export interface FillMenuActions {
  onMonthCopy: () => void;
  onPattern: () => void;
  onImport: () => void;
  onVoucherFill: () => void;
  onAutoRoster: () => void;
}

/**
 * 이달 채우기 — 여러 건을 한 번에 만드는 다섯 가지. 쓰는 순서대로 "처음 채우기"(복사·패턴·파일)와
 * "채운 뒤 맞추기"(바우처 조정·자동 생성)로 나눈다 — 바우처 조정은 채운 근무를 기준으로 계산한다.
 */
export function FillMenuItems({
  canWriteSelectedClient,
  canWrite,
  month,
  run,
  actions,
}: {
  canWriteSelectedClient: boolean;
  canWrite: boolean;
  month: number;
  run: (action: () => void) => void;
  actions: FillMenuActions;
}) {
  const previousMonth = month === 1 ? 12 : month - 1;
  return (
    <>
      <MenuSectionLabel>처음 채우기</MenuSectionLabel>
      {canWriteSelectedClient && (
        <>
          <DescribedMenuItem icon="copy" label="지난달 복사" description={`${previousMonth}월 근무를 같은 주차·같은 요일로 가져옵니다`} onClick={() => run(actions.onMonthCopy)} />
          <DescribedMenuItem icon="pattern" label="반복 패턴 적용" description="저장해 둔 주간 패턴으로 이달을 채웁니다" onClick={() => run(actions.onPattern)} />
        </>
      )}
      {canWrite && (
        <DescribedMenuItem icon="upload" label="파일에서 가져오기" description="엑셀에서 만든 근무 CSV를 올립니다" onClick={() => run(actions.onImport)} />
      )}
      {canWriteSelectedClient ? (
        <>
          <MenuSectionLabel>채운 뒤 맞추기</MenuSectionLabel>
          <DescribedMenuItem icon="voucher" label="바우처 조정 제안" description="남거나 모자란 바우처 시간을 맞추는 안을 냅니다" onClick={() => run(actions.onVoucherFill)} />
          <DescribedMenuItem icon="auto" label="자동 생성" description="패턴·근무 가능 시간으로 초안을 만들어 시나리오로 보여줍니다" onClick={() => run(actions.onAutoRoster)} />
        </>
      ) : (
        <p className="px-3 py-2 text-xs leading-snug text-muted-foreground">
          담당 대상자를 고르면 지난달 복사·반복 패턴·바우처 조정·자동 생성도 쓸 수 있어요.
        </p>
      )}
      <div className="mx-1.5 my-1 border-t border-border" />
      <Link href={settingsHref("patterns")} role="menuitem" className="flex min-h-10 items-center rounded-xl px-3 text-xs font-semibold text-primary hover:bg-muted">
        반복 패턴 관리하러 가기 →
      </Link>
    </>
  );
}

/** ⋯ — 자주 쓰지 않거나 되돌리기 어려운 것만. */
export function MoreMenuItems({
  showScenario,
  showMonthDelete,
  run,
  onOpenScenario,
  onDeleteMonth,
}: {
  showScenario: boolean;
  showMonthDelete: boolean;
  run: (action: () => void) => void;
  onOpenScenario: () => void;
  onDeleteMonth: () => void;
}) {
  return (
    <>
      {showScenario && (
        <DescribedMenuItem icon="scenario" label="시나리오 비교" description="실제 근무를 건드리지 않고 다른 안을 짜 봅니다" onClick={() => run(onOpenScenario)} />
      )}
      {showScenario && showMonthDelete && <div className="mx-1.5 my-1 border-t border-border" />}
      {showMonthDelete && (
        <DescribedMenuItem icon="trash" destructive label="이달 근무 삭제" description="지금 화면에 보이는 근무만 지웁니다" onClick={() => run(onDeleteMonth)} />
      )}
    </>
  );
}

/** 인쇄·저장 항목 — 데스크톱 인쇄 버튼의 ▾와 모바일 "더보기"가 같은 항목을 쓴다. */
export function ExportMenuItems({
  showPrint,
  printFormat,
  run,
  onPrint,
  onExportCsv,
}: {
  showPrint: boolean;
  printFormat?: CalendarPrintFormat;
  run: (action: () => void) => void;
  onPrint: (format: CalendarPrintFormat) => void;
  onExportCsv: () => void;
}) {
  return (
    <>
      {showPrint && (["calendar", "legacy"] as const).map((format) => (
        <CalendarMenuItem
          key={format}
          label={PRINT_FORMAT_LABELS[format]}
          active={printFormat === format}
          activeLabel="기본"
          onClick={() => run(() => onPrint(format))}
          icon={<CommandIcon name={format === "calendar" ? "print" : "legacy"} />}
        />
      ))}
      <CalendarMenuItem label="엑셀(CSV)로 저장" onClick={() => run(onExportCsv)} icon={<CommandIcon name="download" />} />
    </>
  );
}
