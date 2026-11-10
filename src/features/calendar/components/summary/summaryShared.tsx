// src/features/calendar/components/summary/summaryShared.tsx
// SummaryPanel에서 분리한 공용 타입·포맷·소품(현황 패널 워커/매니저 뷰가 공유). 동작 불변.
"use client";
import { Fragment } from "react";
import type { Schedule, Client, Holiday, Worker } from "@/types";
import type { VoucherTableRow } from "@/features/calendar/components/helpers/voucherTable";
// 현황 표의 행 타입은 그 값을 만드는 업무 규칙과 같은 곳(domain)에 산다.
export type { ServiceRow, ClientSummary } from "@/domain/client/clientMonthSummary";
// 표 행 타입은 그 행을 만드는 순수 변환(helpers/voucherTable)과 같은 곳에 산다.
export type { VoucherTableRow, VoucherTableSubRow } from "@/features/calendar/components/helpers/voucherTable";

export interface Props {
  // 구독 중인 월 범위(±1일 포함) 근무 전체 — 월말 익일 근무의 자정 분할 귀속을 위해
  // 지난달 말일 시작 근무까지 포함해 받고, 월 귀속은 패널 안에서 판정한다.
  schedules: Schedule[];
  clients: Client[];
  year: number;
  month: number;
  historicalSchedules: Schedule[];
  /** 이월 이력 조회가 실패했는지 — 실패면 이월·배정을 신뢰할 수 없다(부풀어 오른다). */
  historicalLoadFailed?: boolean;
  /**
   * 이 역할은 이월 이력을 받지 않는다(주거코치 — 서버가 admin·staff에게만 준다, A3-003).
   * 실패가 아니라 오류로 알리지 않지만, 빈 이력으로 계산하면 이월이 부풀어 오르는 것은 같다 — 그래서
   * 이월 줄을 숨기는 데 그치지 않고 배정에서도 이월을 뺀다(이번 달 기본 배정만, 잔여가 부풀지 않는다).
   */
  historicalUnavailable?: boolean;
  /**
   * 이월 이력을 아직 다 받지 못했다 — 첫 요청 중이거나 서버가 계산 중이다(요청당 재계산 예산, A3-004).
   * 빈 이력으로 계산하면 이월이 부풀므로 받을 때까지는 `historicalUnavailable`처럼 이월을 빼고 계산한다.
   */
  historicalLoading?: boolean;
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


// ── 헬퍼 컴포넌트 ────────────────────────────────────────────

const DASH = <span className="text-muted-foreground">—</span>;

/**
 * 바우처 현황 표 — 행=바우처(대상자×바우처가 한 줄), 열=배정/실근무/가산/사용/잔여.
 * 운영에서 쓰던 엑셀 현황과 같은 배치로, 대상자 카드 안에 소형 표로 들어간다.
 *
 * `사용 = 실근무 + 가산`, `잔여 = 배정 − 사용`이다. 지원인력은 별도 chip이 아니라 바우처 행의
 * **하위 행**으로 들어가 같은 열에서 배분이 읽힌다 — 인력 단위로는 배정·잔여가 없어 비운다.
 * 행 값을 만드는 규칙은 helpers/voucherTable(buildVoucherTableRows)에 있다(테스트 있음).
 */
export function VoucherTable({ rows, totalLabel = "합계" }: { rows: VoucherTableRow[]; totalLabel?: string }) {
  if (rows.length === 0) return null;

  // 합계는 **배정이 있는 시간(h) 바우처만** 더한다 — 배정이 없는 요양급여(방문요양·데이케어·
  // 방문목욕)·자부담은 사용시간만 보여주고 합계에는 넣지 않는다(단위가 다른 시니어(회)도 제외).
  const summable = rows.filter((r) => (r.unit ?? "h") === "h" && r.assigned !== undefined);
  const total = (pick: (row: VoucherTableRow) => number) =>
    Math.round(summable.reduce((acc, row) => acc + pick(row), 0) * 100) / 100;

  const remClass = (v: number | undefined) =>
    v === undefined ? "text-muted-foreground" : v > 0 ? "text-green-600" : v === 0 ? "text-muted-foreground" : "text-red-600";

  const remText = (v: number | undefined, unit: string) =>
    v === undefined ? "—" : v < 0 ? `${fmt(-v)} 초과` : `${fmt(v)}${unit}`;

  const bonusCell = (value: number, unit: string) =>
    value > 0 ? <span className="text-amber-600">{fmt(value)}{unit}</span> : <span className="text-muted-foreground">0</span>;

  return (
    <div className="-mx-1 overflow-x-auto px-1">
      <table className="w-full min-w-[20rem] table-fixed text-xs tabular-nums">
        <thead>
          <tr className="text-muted-foreground">
            <th className="w-[24%] py-1 pr-1 text-left font-medium">바우처</th>
            <th className="py-1 px-0.5 text-right font-medium">배정</th>
            <th className="py-1 px-0.5 text-right font-medium">실근무</th>
            <th className="py-1 px-0.5 text-right font-medium">가산</th>
            <th className="py-1 px-0.5 text-right font-medium">사용</th>
            <th className="py-1 pl-0.5 text-right font-medium">잔여</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const unit = r.unit ?? "h";
            return (
              <Fragment key={r.key}>
                <tr className="border-t border-border/60">
                  <td className="py-1 pr-1 text-left">
                    <span className="flex items-center gap-1">
                      {r.color && <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: r.color }} />}
                      <span className="truncate font-medium text-foreground">{r.label}</span>
                    </span>
                  </td>
                  <td className="py-1 px-0.5 text-right text-foreground">
                    {r.assigned !== undefined ? `${fmt(r.assigned)}${unit}` : DASH}
                  </td>
                  <td className="py-1 px-0.5 text-right text-foreground">{fmt(r.baseUsed)}{unit}</td>
                  <td className="py-1 px-0.5 text-right">{bonusCell(r.bonus, unit)}</td>
                  <td className="py-1 px-0.5 text-right font-semibold text-foreground">{fmt(r.used)}{unit}</td>
                  <td className={`py-1 pl-0.5 text-right font-semibold ${remClass(r.remaining)}`}>
                    {remText(r.remaining, unit)}
                  </td>
                </tr>
                {r.children.map((child) => (
                  <tr key={child.key} className="bg-muted/20 text-muted-foreground">
                    <td className="py-0.5 pl-3 pr-1 text-left">
                      <span className="block truncate">{child.label}</span>
                    </td>
                    <td className="py-0.5 px-0.5 text-right">{DASH}</td>
                    <td className="py-0.5 px-0.5 text-right">{fmt(child.baseUsed)}{unit}</td>
                    <td className="py-0.5 px-0.5 text-right">{bonusCell(child.bonus, unit)}</td>
                    <td className="py-0.5 px-0.5 text-right">{fmt(child.used)}{unit}</td>
                    <td className="py-0.5 pl-0.5 text-right">{DASH}</td>
                  </tr>
                ))}
              </Fragment>
            );
          })}
          {summable.length > 1 && (
            <tr className="border-t-2 border-border bg-muted/40 font-semibold text-foreground">
              <td className="py-1 pr-1 text-left" title="배정이 있는 바우처만 합산합니다">{totalLabel}</td>
              <td className="py-1 px-0.5 text-right">{fmt(total((r) => r.assigned ?? 0))}h</td>
              <td className="py-1 px-0.5 text-right">{fmt(total((r) => r.baseUsed))}h</td>
              <td className="py-1 px-0.5 text-right">{bonusCell(total((r) => r.bonus), "h")}</td>
              <td className="py-1 px-0.5 text-right">{fmt(total((r) => r.used))}h</td>
              <td className={`py-1 pl-0.5 text-right ${remClass(total((r) => r.remaining ?? 0))}`}>
                {remText(total((r) => r.remaining ?? 0), "h")}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
