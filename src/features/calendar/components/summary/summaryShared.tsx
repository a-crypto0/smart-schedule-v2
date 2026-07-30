// src/components/calendar/summary/summaryShared.tsx
// SummaryPanel에서 분리한 공용 타입·포맷·소품(현황 패널 워커/매니저 뷰가 공유). 동작 불변.
"use client";
import { LTC_RATE_SERVICES } from "@/constants";
import type { Schedule, Client, Holiday, UnitPrice } from "@/types";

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

/**
 * 바우처 현황 표 — 행=바우처(대상자×바우처가 한 줄), 열=배정/사용/추가/잔여.
 * 운영에서 쓰던 엑셀 현황과 같은 배치로, 대상자 카드 안에 소형 표로 들어간다.
 * 잔여는 가산(추가)을 포함한 사용시간 기준으로 계산한 값을 그대로 받는다.
 */
export interface VoucherTableRow {
  key: string;
  label: string;          // 바우처명 (예: 활동지원)
  color?: string;         // 서비스 색 — 행 왼쪽 색 막대
  assigned?: number;      // 배정(유효 한도). 자부담처럼 배정이 없으면 undefined
  used: number;           // 사용(실근무 + 가산)
  bonus: number;          // 추가(가산)
  remaining?: number;     // 잔여 = 배정 − 사용. 배정이 없으면 undefined
  unit?: string;          // 기본 "h", 시니어는 "회"
}

export function VoucherTable({ rows, totalLabel = "합계" }: { rows: VoucherTableRow[]; totalLabel?: string }) {
  if (rows.length === 0) return null;

  const sum = (pick: (r: VoucherTableRow) => number | undefined) =>
    rows.reduce((acc, r) => acc + (pick(r) ?? 0), 0);
  // 시간 단위(h) 행만 합계에 넣는다 — 시니어(회)처럼 단위가 다른 행은 섞지 않는다.
  const hourRows = rows.filter((r) => (r.unit ?? "h") === "h");
  const hasAssigned = hourRows.some((r) => r.assigned !== undefined);
  const totalAssigned = hasAssigned ? sum((r) => (r.unit ?? "h") === "h" ? r.assigned : 0) : undefined;
  const totalUsed = hourRows.reduce((acc, r) => acc + r.used, 0);
  const totalBonus = hourRows.reduce((acc, r) => acc + r.bonus, 0);
  const totalRemaining = hasAssigned
    ? hourRows.reduce((acc, r) => acc + (r.remaining ?? 0), 0)
    : undefined;

  const remClass = (v: number | undefined) =>
    v === undefined ? "text-muted-foreground" : v > 0 ? "text-green-600" : v === 0 ? "text-muted-foreground" : "text-red-600";

  const remText = (v: number | undefined, unit: string) =>
    v === undefined ? "—" : v < 0 ? `${fmt(-v)} 초과` : `${fmt(v)}${unit}`;

  return (
    <table className="w-full table-fixed text-xs tabular-nums">
      <thead>
        <tr className="text-muted-foreground">
          <th className="w-[34%] py-1 pr-1 text-left font-medium">바우처</th>
          <th className="py-1 px-0.5 text-right font-medium">배정</th>
          <th className="py-1 px-0.5 text-right font-medium">사용</th>
          <th className="py-1 px-0.5 text-right font-medium">추가</th>
          <th className="py-1 pl-0.5 text-right font-medium">잔여</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const unit = r.unit ?? "h";
          return (
            <tr key={r.key} className="border-t border-border/60">
              <td className="py-1 pr-1 text-left">
                <span className="flex items-center gap-1">
                  {r.color && <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: r.color }} />}
                  <span className="truncate font-medium text-foreground">{r.label}</span>
                </span>
              </td>
              <td className="py-1 px-0.5 text-right text-foreground">
                {r.assigned !== undefined ? `${fmt(r.assigned)}${unit}` : <span className="text-muted-foreground">—</span>}
              </td>
              <td className="py-1 px-0.5 text-right font-semibold text-foreground">{fmt(r.used)}{unit}</td>
              <td className="py-1 px-0.5 text-right">
                {r.bonus > 0 ? <span className="text-amber-600">{fmt(r.bonus)}{unit}</span> : <span className="text-muted-foreground">0</span>}
              </td>
              <td className={`py-1 pl-0.5 text-right font-semibold ${remClass(r.remaining)}`}>
                {remText(r.remaining, unit)}
              </td>
            </tr>
          );
        })}
        {hourRows.length > 1 && (
          <tr className="border-t-2 border-border bg-muted/40 font-semibold text-foreground">
            <td className="py-1 pr-1 text-left">{totalLabel}</td>
            <td className="py-1 px-0.5 text-right">
              {totalAssigned !== undefined ? `${fmt(totalAssigned)}h` : <span className="text-muted-foreground">—</span>}
            </td>
            <td className="py-1 px-0.5 text-right">{fmt(totalUsed)}h</td>
            <td className="py-1 px-0.5 text-right">
              {totalBonus > 0 ? <span className="text-amber-600">{fmt(totalBonus)}h</span> : "0"}
            </td>
            <td className={`py-1 pl-0.5 text-right ${remClass(totalRemaining)}`}>{remText(totalRemaining, "h")}</td>
          </tr>
        )}
      </tbody>
    </table>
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
