// src/features/calendar/components/summary/WorkerSummaryPanel.tsx
// 지원인력(worker) 현황 뷰 — 본인 이번 달 근무/급여. 지원인력 전용과 주거코치+지원인력 겸직이 쓴다(SummaryPanel).
"use client";
import { useMemo } from "react";
import { SERVICE_COLORS } from "@/constants";
import { buildMonthPrefix } from "@/domain/schedule/monthlyAttribution";
import { aggregateWorkerSchedules } from "@/domain/schedule/summaryAggregation";
import { HelpTip } from "@/components/ui/HelpTip";
import { fmt, PANEL_CLASSES, type Props } from "./summaryShared";


export function WorkerSummaryPanel({
  schedules, year, month, workerId, onClose, loading = false, loadFailed = false,
}: Props & {
  workerId: string;
  /**
   * 본인 근무를 아직 받는 중 — 겸직(주거코치+지원인력)은 패널이 본인 월 근무를 따로 받는다(SummaryPanel).
   * 빈 목록으로 그리면 '근무 기록이 없습니다'·0h가 사실처럼 보이므로 합계 대신 '불러오는 중'을 보인다.
   */
  loading?: boolean;
  /** 본인 근무를 받지 못했다 — '불러오는 중'에 머물지 않고 못 받았다고 알린다(0h를 사실처럼 보이지도 않는다). */
  loadFailed?: boolean;
}) {
  // 지원인력 뷰는 급여 월 귀속과 동일하게 시작일(문서 date) 기준으로 이번 달 근무만 집계한다.
  const summary = useMemo(() => {
    const monthPrefix = buildMonthPrefix(year, month);
    return aggregateWorkerSchedules(schedules.filter((s) => s.date.startsWith(monthPrefix)), workerId);
  }, [schedules, year, month, workerId]);
  // 받는 중이거나 못 받았으면 합계는 모른다 — 빈 목록의 0h·'기록 없음'을 보이지 않는다.
  const unknown = loading || loadFailed;

  return (
    <div className={PANEL_CLASSES}>
      {/* Header */}
      <div className="flex items-center justify-between pl-4 pr-1 py-1 border-b border-border">
        <h3 className="text-sm font-semibold text-foreground">내 근무 현황 — {year}년 {month}월</h3>
        <button
          onClick={onClose}
          aria-label="현황 패널 닫기"
          className="w-11 h-11 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors text-lg leading-none"
        >
          ×
        </button>
      </div>

      {/* 총 근무 요약 */}
      <div className="px-4 py-3 border-b border-border bg-muted/40">
        <div className="flex items-baseline justify-between">
          <span className="text-xs text-muted-foreground">이번 달 총 근무</span>
          <span className="text-xl font-bold text-foreground">{unknown ? "—" : `${fmt(summary.total)}h`}</span>
        </div>
        {!unknown && (
          <div className="mt-0.5 text-xs text-muted-foreground">
            실근무 <b className="text-foreground">{fmt(summary.totalHours)}h</b>
            {summary.totalBonus > 0 && (
              <>
                {" · "}가산 <b className="text-amber-600">{fmt(summary.totalBonus)}h</b>{" "}
                <HelpTip label="가산 도움말" text="가산: 야간·일요일·공휴일 근무에 추가로 인정되는 시간입니다. 같은 날 활동지원·자부담을 합해 하루 최대 4시간까지 인정됩니다." />
              </>
            )}
            {" · "}{summary.totalCount}건
          </div>
        )}
      </div>

      {/* 대상자별 근무 */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {loadFailed ? (
          <p className="text-xs text-destructive text-center py-8" role="alert">
            내 근무를 불러오지 못했습니다. 현황을 닫았다가 다시 열거나 새로고침해 주세요.
          </p>
        ) : loading ? (
          <p className="text-xs text-muted-foreground text-center py-8" role="status">내 근무를 불러오는 중입니다…</p>
        ) : summary.clients.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-8">이번 달 근무 기록이 없습니다.</p>
        ) : (
          summary.clients.map((c) => (
            <div key={c.clientId} className="rounded-lg border border-border bg-card overflow-hidden">
              <div className="flex items-center justify-between px-3 py-2 bg-muted/50 border-b border-border">
                <span className="text-xs font-semibold text-foreground">{c.clientName}</span>
                <span className="text-xs text-muted-foreground">
                  <b className="text-foreground">{fmt(c.hours)}h</b>
                  {c.bonus > 0 && <span className="text-amber-600"> (가산 {fmt(c.bonus)})</span>}
                  {" · "}{c.count}건
                </span>
              </div>
              <div className="px-3 py-2 space-y-1">
                {c.byService.map((s) => {
                  const color = SERVICE_COLORS[s.service] ?? "#6B7280";
                  return (
                    <div key={s.service} className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-1.5 text-foreground">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
                        {s.service}
                      </span>
                      <span className="text-muted-foreground">
                        {fmt(s.hours)}h
                        {s.bonus > 0 && <span className="text-amber-600"> (가산 {fmt(s.bonus)})</span>}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Footer */}
      {!unknown && (
        <div className="border-t px-4 py-2.5 text-xs text-muted-foreground flex justify-between items-center">
          <span>총 {summary.totalCount}건</span>
          <span className="font-medium text-foreground">{fmt(summary.total)}h</span>
        </div>
      )}
    </div>
  );
}

// ── 관리(사회복지사/관리자) 뷰 — 대상자별 한도·바우처 현황 ──────

