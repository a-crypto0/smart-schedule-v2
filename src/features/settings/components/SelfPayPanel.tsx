"use client";
import { useMemo } from "react";
import { Button } from "@/components/ui/Button";
import { RateControlBar } from "@/features/settings/components/RateControlBar";
import { SettingsPanelHeader } from "@/features/settings/components/SettingsPanelHeader";
import { useMonthlyRateSheet } from "@/features/settings/components/useMonthlyRateSheet";
import { useMonthlyReport } from "@/features/settings/hooks/useMonthlyReport";
import { fetchSelfPaySummary } from "@/services/report.service";
import { applySelfPayRates, buildSelfPayCsv, groupSelfPayByWorker, summarizeSelfPay, type SelfPaySummary } from "@/domain/payroll/selfPay";
import toast from "react-hot-toast";

const EMPTY_SELF_PAY_SUMMARY: SelfPaySummary = summarizeSelfPay({
  schedules: [],
  holidaySet: new Set(),
});

export function SelfPayPanel() {
  // 월 요약은 서버 캐시(/api/reports/self-pay)에서 가져온다 — 월 전체 schedules 직접 구독 제거.
  const report = useMonthlyReport(fetchSelfPaySummary, "자부담");
  const { year, month, moveMonth, loading, error } = report;
  // 화면 달 요약이 없으면(달 이동 중·실패) 빈 요약으로 계산만 하고 숫자는 "—"로 둔다(A6-002).
  const shown = report.summary !== null;
  const summary = report.summary ?? EMPTY_SELF_PAY_SUMMARY;

  const rateSheet = useMonthlyRateSheet("selfPay", year, month);

  const costSummary = useMemo(() => applySelfPayRates(summary, rateSheet.values), [summary, rateSheet.values]);
  const costByClient = useMemo(
    () => new Map(costSummary.rows.map((row) => [row.clientId, row])),
    [costSummary],
  );
  const workerSummary = useMemo(() => groupSelfPayByWorker(summary, rateSheet.values), [summary, rateSheet.values]);

  function downloadCsv() {
    // 단추가 막혀 있어도 한 번 더 막는다 — 새 달 제목에 옛 달 시간이나 옛 달 시급이 든 명세서가 나가면 안 된다.
    if (!report.ready || !rateSheet.loaded) return;
    if (summary.entries.length === 0) {
      toast.error("내보낼 자부담 데이터가 없습니다.");
      return;
    }
    const csv = buildSelfPayCsv(summary, { year, month }, rateSheet.values);
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `self-pay-${year}-${String(month).padStart(2, "0")}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success("자부담 명세서 CSV를 다운로드했습니다.");
  }

  const hoursText = (value: number) => (shown ? `${value}h` : "—");

  const ratePlaceholder = rateSheet.values.defaultRate > 0
    ? `기본 ${rateSheet.values.defaultRate.toLocaleString()}`
    : "시급";

  return (
    <div className="space-y-6">
      <SettingsPanelHeader
        title="자부담 명세서"
        description="대상자별 자부담 근무 시간을 집계하고 시급(단가)으로 월 비용을 계산합니다"
        actions={
          <>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={report.refresh}
              disabled={loading}
              aria-label="새로고침"
              title="최신 데이터로 다시 계산"
            >
              <svg className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
            </Button>
            <Button type="button" variant="ghost" size="icon" onClick={() => moveMonth(-1)} aria-label="이전 달">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </Button>
            <span className="w-24 text-center text-sm font-semibold text-foreground">
              {year}.{String(month).padStart(2, "0")}
            </span>
            <Button type="button" variant="ghost" size="icon" onClick={() => moveMonth(1)} aria-label="다음 달">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </Button>
          </>
        }
      />

      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3">
          <div className="flex items-start gap-2">
            <svg className="w-5 h-5 text-destructive shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-destructive">자부담 데이터를 불러오지 못했습니다</p>
              <p className="text-sm text-destructive/80 mt-0.5 break-words">{error}</p>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={report.refresh} disabled={loading}>
              다시 시도
            </Button>
          </div>
        </div>
      )}

      <RateControlBar
        defaultRate={rateSheet.defaultRate}
        onDefaultRateChange={rateSheet.setDefaultRate}
        defaultRateLabel="기본 단가(시급)"
        totalLabel="총 월 비용"
        totalAmount={shown && rateSheet.loaded ? costSummary.totalCost : null}
        dirty={rateSheet.dirty}
        saving={rateSheet.saving}
        canDownloadCsv={report.ready && rateSheet.loaded && summary.entries.length > 0}
        onSave={rateSheet.save}
        onDownloadCsv={downloadCsv}
        showLoadPreviousMonth={rateSheet.isEmpty}
        loadingPreviousMonth={rateSheet.loadingPrev}
        onLoadPreviousMonth={rateSheet.loadPreviousMonth}
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-border p-3">
          <p className="settings-label">기본시간</p>
          <p className="mt-1 text-xl font-semibold text-foreground">{hoursText(summary.total.basicHours)}</p>
        </div>
        <div className="rounded-lg border border-border p-3">
          <p className="settings-label">가산시간</p>
          <p className="mt-1 text-xl font-semibold text-foreground">{hoursText(summary.total.bonusHours)}</p>
        </div>
        <div className="rounded-lg border border-border p-3">
          <p className="settings-label">청구시간</p>
          <p className="mt-1 text-xl font-semibold text-foreground">{hoursText(summary.total.totalHours)}</p>
        </div>
      </div>

      {shown && (
        <p className="text-sm text-muted-foreground">
          {loading ? "불러오는 중…" : `대상 기록 ${summary.entries.length}건 · 대상자 ${summary.rows.length}명`}
        </p>
      )}

      <div className="border border-border rounded-xl overflow-hidden">
        {summary.rows.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            {shown
              ? "이번 달 자부담 근무가 없습니다."
              : loading ? "불러오는 중…" : "이 달 자부담 데이터를 불러오지 못했습니다. 위의 '다시 시도'를 눌러 주세요."}
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-muted/60 text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2 text-left font-medium">대상자</th>
                <th className="px-3 py-2 text-right font-medium">건수</th>
                <th className="px-3 py-2 text-right font-medium">기본</th>
                <th className="px-3 py-2 text-right font-medium">가산</th>
                <th className="px-3 py-2 text-right font-medium">청구</th>
                <th className="px-3 py-2 text-right font-medium">시급</th>
                <th className="px-4 py-2 text-right font-medium">월 비용</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {summary.rows.map((row) => {
                const costRow = costByClient.get(row.clientId);
                return (
                  <tr key={row.clientId} className="bg-card">
                    <td className="px-4 py-2 font-medium text-foreground">{row.clientName}</td>
                    <td className="px-3 py-2 text-right text-muted-foreground">{row.entryCount}</td>
                    <td className="px-3 py-2 text-right">{row.basicHours}h</td>
                    <td className="px-3 py-2 text-right">{row.bonusHours}h</td>
                    <td className="px-3 py-2 text-right font-semibold text-foreground">{row.totalHours}h</td>
                    <td className="px-3 py-2 text-right">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={rateSheet.rateInputs[row.clientId] ?? ""}
                        onChange={(e) => rateSheet.setRate(row.clientId, e.target.value)}
                        placeholder={ratePlaceholder}
                        aria-label={`${row.clientName} 시급`}
                        className="w-24 h-8 px-2 text-right text-sm bg-background border border-input rounded-md focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                      />
                    </td>
                    <td className="px-4 py-2 text-right font-semibold text-foreground whitespace-nowrap">
                      {(costRow?.monthlyCost ?? 0).toLocaleString()}원
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-muted/40 font-semibold text-foreground">
                <td className="px-4 py-2.5">합계</td>
                <td className="px-3 py-2.5 text-right text-muted-foreground">{summary.total.entryCount}</td>
                <td className="px-3 py-2.5 text-right">{summary.total.basicHours}h</td>
                <td className="px-3 py-2.5 text-right">{summary.total.bonusHours}h</td>
                <td className="px-3 py-2.5 text-right">{summary.total.totalHours}h</td>
                <td className="px-3 py-2.5" />
                <td className="px-4 py-2.5 text-right text-primary whitespace-nowrap">
                  {costSummary.totalCost.toLocaleString()}원
                </td>
              </tr>
            </tfoot>
          </table>
        )}
      </div>

      {summary.entries.length > 0 && (
        <div className="border border-border rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-4 py-2 bg-muted/60">
            <span className="text-xs font-semibold text-muted-foreground">지원인력별 지급</span>
            <span className="text-xs text-muted-foreground">
              지원인력 {workerSummary.rows.length}명 · 합계 <span className="font-semibold text-foreground">{workerSummary.totalAmount.toLocaleString()}원</span>
            </span>
          </div>
          <div className="divide-y divide-border max-h-96 overflow-y-auto custom-scrollbar">
            {workerSummary.rows.map((w) => (
              <div key={w.workerId} className="px-4 py-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-medium text-foreground">{w.workerName}</div>
                  <div className="text-sm whitespace-nowrap">
                    <span className="text-xs text-muted-foreground">{w.totalHours}h · {w.entryCount}건</span>
                    <span className="ml-2 font-semibold text-primary">{w.amount.toLocaleString()}원</span>
                  </div>
                </div>
                <div className="mt-1.5 space-y-1.5">
                  {w.entries.map((e) => (
                    <div key={e.id} className="text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-muted-foreground">
                          {e.date} · {e.startTime}~{e.endTime}{e.isOvernightEnd ? " (익일)" : ""} · {e.clientName}
                        </span>
                        <span className="whitespace-nowrap font-medium text-foreground">{e.amount.toLocaleString()}원</span>
                      </div>
                      <div className="text-muted-foreground/80">
                        기본 {e.basicHours}h · 가산 {e.bonusHours}h · 청구 {e.totalHours}h
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
