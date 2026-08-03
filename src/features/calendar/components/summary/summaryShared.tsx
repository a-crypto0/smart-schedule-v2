// src/components/calendar/summary/summaryShared.tsx
// SummaryPanel에서 분리한 공용 타입·포맷·소품(현황 패널 워커/매니저 뷰가 공유). 동작 불변.
"use client";
import { LTC_RATE_SERVICES } from "@/constants";
import type { Schedule, Client, Holiday, UnitPrice, Worker } from "@/types";

export interface ServiceRow {
  service: string;
  usedHours: number;
  bonusHours: number;
  limitHours: number | undefined;
  carryoverHours: number;
  복지부Base: number;
  extendedDeduction: number;               // 주간활동 확장형 — 활동지원 한도에서 차감된 시간
  holidayBonusHours: number;               // 서울시 명절 추가 — 명절 달 활동지원 한도에 더한 시간
  effectiveLimitHours: number | undefined;
  annualStats?: { usedSoFar: number; remainingAnnual: number; annualLimit: number };
  totalCost: number;
  workerBreakdown: Record<string, number>;      // workerName → hours (effectiveHours + bonusHours)
  workerBonusBreakdown: Record<string, number>; // workerName → 가산(추가 수당) 시간만
  nextCarryover: number;                   // 활동지원 복지부 다음달 이월 예상
  visitCount: number;                      // LTC 방문 횟수
}

export interface ClientSummary {
  client: Client;
  totalUsed: number;
  totalBonus: number;
  totalCount: number;
  totalCost: number;
  services: ServiceRow[];
}

export interface Props {
  // 구독 중인 월 범위(±1일 포함) 근무 전체 — 월말 익일 근무의 자정 분할 귀속을 위해
  // 지난달 말일 시작 근무까지 포함해 받고, 월 귀속은 패널 안에서 판정한다.
  schedules: Schedule[];
  clients: Client[];
  year: number;
  month: number;
  historicalSchedules: Schedule[];
  holidays: Holiday[];
  // 지원인력 디렉터리(memo 포함) — 매니저 현황 뷰에서 이번 달 근무한 근무자의 메모 표시에 사용.
  // worker-only 뷰(WorkerSummaryPanel)는 사용하지 않아 옵셔널이다.
  workers?: Worker[];
  onClose: () => void;
}

// 패널 배치 — 좁은/중간 화면은 우측 오버레이, 넓은 화면(xl+)은 달력 오른쪽 도킹.
// 도킹 너비도 화면 비율을 넘지 않게 제한해 달력 7열을 함께 보존한다.
export const PANEL_CLASSES =
  "no-print fixed inset-y-0 right-0 z-40 w-96 max-w-[90vw] bg-card shadow-2xl border-l border-border flex flex-col " +
  "xl:static xl:inset-auto xl:z-auto xl:h-full xl:w-[22rem] xl:max-w-[32vw] xl:shrink-0 xl:shadow-none 2xl:w-96";

// ── 순수 헬퍼 ────────────────────────────────────────────────

export function fmt(h: number) {
  return h % 1 === 0 ? String(h) : h.toFixed(1);
}

export function fmtWon(n: number) {
  return n.toLocaleString() + "원";
}

export function lookupUnitPrice(
  service: string,
  grade: string | undefined,
  durationMin: number,
  unitPrices: UnitPrice[]
): number {
  if (!LTC_RATE_SERVICES.includes(service as typeof LTC_RATE_SERVICES[number])) return 0;
  const match = unitPrices.find(
    (p) =>
      p.service === service &&
      (p.grade === grade || p.grade === "공통") &&
      p.minMinutes <= durationMin &&
      durationMin < p.maxMinutes
  );
  return match?.basePrice ?? 0;
}

// ── 헬퍼 컴포넌트 ────────────────────────────────────────────

/** 배정·사용·잔여 한 줄 표시 (progress bar 대체) */
export function StatRow({
  assigned,
  used,
  remaining,
  unit = "h",
}: {
  assigned?: number;
  used: number;
  remaining?: number;
  unit?: string;
}) {
  const remColor =
    remaining === undefined
      ? "text-muted-foreground"
      : remaining > 0
      ? "text-green-600"
      : remaining === 0
      ? "text-muted-foreground"
      : "text-red-600";

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs mt-0.5">
      {assigned !== undefined && (
        <span className="text-muted-foreground">
          배정 <b className="text-foreground">{fmt(assigned)}{unit}</b>
        </span>
      )}
      <span className="text-muted-foreground">
        사용 <b className="text-foreground">{fmt(used)}{unit}</b>
      </span>
      {remaining !== undefined && (
        <span className="text-muted-foreground">
          잔여{" "}
          <b className={remColor}>
            {remaining < 0
              ? `${fmt(-remaining)}${unit} 초과`
              : `${fmt(remaining)}${unit}`}
          </b>
        </span>
      )}
    </div>
  );
}

/** 지원인력별 시간 chip — 기본시간(가산 제외)을 표시하고, 가산은 별도로 "(가산 N)"으로 병기 */
export function WorkerChips({
  breakdown,
  bonus,
}: {
  breakdown: Record<string, number>;
  bonus?: Record<string, number>;
}) {
  const entries = Object.entries(breakdown).sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1 mt-1">
      {entries.map(([name, hours]) => {
        const bonusHours = bonus?.[name] ?? 0;
        // breakdown은 기본+가산 합계이므로 가산을 빼서 기본시간만 표시한다.
        const baseHours = hours - bonusHours;
        return (
          <span
            key={name}
            className="px-1.5 py-0.5 rounded bg-muted text-xs text-muted-foreground"
            title={bonusHours > 0 ? `기본 ${fmt(baseHours)}h + 가산 ${fmt(bonusHours)}h` : undefined}
          >
            {name} {fmt(baseHours)}h
            {bonusHours > 0 && <span className="text-amber-600"> (가산 {fmt(bonusHours)})</span>}
          </span>
        );
      })}
    </div>
  );
}
