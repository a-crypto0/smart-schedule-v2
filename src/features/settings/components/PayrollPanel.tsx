"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { RateControlBar } from "@/features/settings/components/RateControlBar";
import { SettingsPanelHeader } from "@/features/settings/components/SettingsPanelHeader";
import { CareRosterFormSection } from "@/features/settings/components/CareRosterFormSection";
import { useMonthlyRateSheet } from "@/features/settings/components/useMonthlyRateSheet";
import { fetchPayrollSummary } from "@/services/report.service";
import { subscribeHouseCoachConfig } from "@/services/house-coach.service";
import {
  applyPayrollRates, buildCoachMonthlyInputs, summarizePayroll, type PayrollSummary,
} from "@/domain/payroll/payroll";
import { buildPayrollCsv } from "@/domain/payroll/payrollCsv";
import { summarizeCoachPayroll } from "@/domain/payroll/coachPayroll";
import { resolveRate } from "@/domain/payroll/rateSheet";
import { reportErrorMessage } from "@/utils/reportError";
import { HOUSE_COACH_DAY_TYPE_LABELS } from "@/constants";
import type { HouseCoachConfig } from "@/types";
import toast from "react-hot-toast";

const EMPTY_PAYROLL_SUMMARY: PayrollSummary = summarizePayroll({
  schedules: [],
  houseCoachShifts: [],
  holidaySet: new Set(),
});

export function PayrollPanel() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  // 월 요약은 서버 캐시(/api/reports/payroll)에서 가져온다 — 월 전체 schedules 직접 구독 제거.
  const [summary, setSummary] = useState<PayrollSummary>(EMPTY_PAYROLL_SUMMARY);
  const [coachConfig, setCoachConfig] = useState<HouseCoachConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReport = useCallback((opts?: { refresh?: boolean }) => {
    let cancelled = false;
    setLoading(true);
    fetchPayrollSummary(year, month, opts)
      .then((data) => { if (!cancelled) { setSummary(data); setError(null); } })
      .catch((e) => {
        if (cancelled) return;
        console.error("payroll report load failed:", e);
        const reason = reportErrorMessage(e instanceof Error ? e.message : "");
        setError(reason);
        toast.error(`급여 데이터를 불러오지 못했습니다: ${reason}`);
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [year, month]);

  useEffect(() => loadReport(), [loadReport]);
  useEffect(() => subscribeHouseCoachConfig(setCoachConfig), []);

  const rateSheet = useMonthlyRateSheet("payroll", year, month);

  const paySummary = useMemo(() => applyPayrollRates(summary, rateSheet.values), [summary, rateSheet.values]);
  const payByWorker = useMemo(
    () => new Map(paySummary.rows.map((row) => [row.workerId, row])),
    [paySummary],
  );
  // 주거코치 월급여 — 엑셀 산식(기본급+연장·야간·휴일 가산+주휴+유급휴일+연차+교육) 그대로
  const coachPaySummary = useMemo(() => summarizeCoachPayroll({
    coaches: buildCoachMonthlyInputs(summary),
    monthHolidayDates: summary.monthHolidayDates ?? [],
    config: coachConfig,
    rateSheet: rateSheet.values,
  }), [summary, coachConfig, rateSheet.values]);

  function moveMonth(delta: number) {
    const value = new Date(year, month - 1 + delta, 1);
    setYear(value.getFullYear());
    setMonth(value.getMonth() + 1);
  }

  function downloadCsv() {
    if (summary.entries.length === 0) {
      toast.error("내보낼 급여명세서 데이터가 없습니다.");
      return;
    }
    const csv = buildPayrollCsv(summary, { year, month }, rateSheet.values, coachPaySummary);
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `payroll-${year}-${String(month).padStart(2, "0")}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success("급여명세서 CSV를 다운로드했습니다.");
  }

  const wagePlaceholder = rateSheet.values.defaultRate > 0
    ? `기본 ${rateSheet.values.defaultRate.toLocaleString()}`
    : "시급";

  return (
    <div className="space-y-6">
      <SettingsPanelHeader
        title="급여명세서"
        description="돌봄코치, 일용근로, 주거코치 근무의 환산 시간을 집계하고 시급으로 월급을 계산합니다"
        actions={
          <>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => loadReport({ refresh: true })}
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
              <p className="text-sm font-medium text-destructive">급여 데이터를 불러오지 못했습니다</p>
              <p className="text-sm text-destructive/80 mt-0.5 break-words">{error}</p>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={() => loadReport({ refresh: true })} disabled={loading}>
              다시 시도
            </Button>
          </div>
        </div>
      )}

      <RateControlBar
        defaultRate={rateSheet.defaultRate}
        onDefaultRateChange={rateSheet.setDefaultRate}
        defaultRateLabel="기본 시급"
        totalLabel="총 월 지급액"
        totalAmount={paySummary.totalPay}
        dirty={rateSheet.dirty}
        saving={rateSheet.saving}
        hasRecords={summary.entries.length > 0}
        onSave={rateSheet.save}
        onDownloadCsv={downloadCsv}
        showLoadPreviousMonth={rateSheet.isEmpty}
        loadingPreviousMonth={rateSheet.loadingPrev}
        onLoadPreviousMonth={rateSheet.loadPreviousMonth}
      />

      <div className="grid gap-3 sm:grid-cols-5">
        <div className="rounded-lg border border-border p-3">
          <p className="settings-label">기본시간</p>
          <p className="mt-1 text-xl font-semibold text-foreground">{summary.total.basicHours}h</p>
        </div>
        <div className="rounded-lg border border-border p-3">
          <p className="settings-label">연장가산</p>
          <p className="mt-1 text-xl font-semibold text-foreground">{summary.total.overtimeBonusHours ?? 0}h</p>
        </div>
        <div className="rounded-lg border border-border p-3">
          <p className="settings-label">야간가산</p>
          <p className="mt-1 text-xl font-semibold text-foreground">{summary.total.nightBonusHours}h</p>
        </div>
        <div className="rounded-lg border border-border p-3">
          <p className="settings-label">휴일가산</p>
          <p className="mt-1 text-xl font-semibold text-foreground">{summary.total.holidayBonusHours}h</p>
        </div>
        <div className="rounded-lg border border-border p-3">
          <p className="settings-label">지급환산</p>
          <p className="mt-1 text-xl font-semibold text-foreground">{summary.total.totalPayableHours}h</p>
        </div>
      </div>

      <p className="text-sm text-muted-foreground">
        {loading ? "불러오는 중…" : `대상 기록 ${summary.entries.length}건 · 직원 ${summary.rows.length}명`}
      </p>

      <div className="border border-border rounded-xl overflow-hidden">
        {summary.rows.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            이번 달 급여명세서 대상 근무가 없습니다.
          </div>
        ) : (
          /* 좁은 화면: 가로 스크롤 + 직원 열 고정 */
          <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-muted text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2 text-left font-medium sticky left-0 z-10 bg-muted">직원</th>
                <th className="px-3 py-2 text-right font-medium">건수</th>
                <th className="px-3 py-2 text-right font-medium">기본</th>
                <th className="px-3 py-2 text-right font-medium">연장</th>
                <th className="px-3 py-2 text-right font-medium">야간</th>
                <th className="px-3 py-2 text-right font-medium">휴일</th>
                <th className="px-3 py-2 text-right font-medium">지급환산</th>
                <th className="px-3 py-2 text-right font-medium">시급</th>
                <th className="px-4 py-2 text-right font-medium">월급</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {summary.rows.map((row) => {
                const payRow = payByWorker.get(row.workerId);
                return (
                  <tr key={row.workerId} className="bg-card">
                    <td className="px-4 py-2 font-medium text-foreground sticky left-0 z-10 bg-card">{row.workerName}</td>
                    <td className="px-3 py-2 text-right text-muted-foreground">{row.entryCount}</td>
                    <td className="px-3 py-2 text-right">{row.basicHours}h</td>
                    <td className="px-3 py-2 text-right">{row.overtimeBonusHours ?? 0}h</td>
                    <td className="px-3 py-2 text-right">{row.nightBonusHours}h</td>
                    <td className="px-3 py-2 text-right">{row.holidayBonusHours}h</td>
                    <td className="px-3 py-2 text-right font-semibold text-foreground">{row.totalPayableHours}h</td>
                    <td className="px-3 py-2 text-right">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={rateSheet.rateInputs[row.workerId] ?? ""}
                        onChange={(e) => rateSheet.setRate(row.workerId, e.target.value)}
                        placeholder={wagePlaceholder}
                        aria-label={`${row.workerName} 시급`}
                        className="w-24 h-8 px-2 text-right text-sm bg-background border border-input rounded-md focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                      />
                    </td>
                    <td className="px-4 py-2 text-right font-semibold text-foreground whitespace-nowrap">
                      {(payRow?.monthlyPay ?? 0).toLocaleString()}원
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-muted font-semibold text-foreground">
                <td className="px-4 py-2.5 sticky left-0 z-10 bg-muted">합계</td>
                <td className="px-3 py-2.5 text-right text-muted-foreground">{summary.total.entryCount}</td>
                <td className="px-3 py-2.5 text-right">{summary.total.basicHours}h</td>
                <td className="px-3 py-2.5 text-right">{summary.total.overtimeBonusHours ?? 0}h</td>
                <td className="px-3 py-2.5 text-right">{summary.total.nightBonusHours}h</td>
                <td className="px-3 py-2.5 text-right">{summary.total.holidayBonusHours}h</td>
                <td className="px-3 py-2.5 text-right">{summary.total.totalPayableHours}h</td>
                <td className="px-3 py-2.5" />
                <td className="px-4 py-2.5 text-right text-primary whitespace-nowrap">
                  {paySummary.totalPay.toLocaleString()}원
                </td>
              </tr>
            </tfoot>
          </table>
          </div>
        )}
      </div>

      <CareRosterFormSection summary={summary} year={year} month={month} rateSheet={rateSheet.values} />

      {coachPaySummary.rows.length > 0 && (
        <div className="space-y-3">
          <div>
            <h4 className="text-base font-semibold text-foreground">주거코치 월급여</h4>
            <p className="text-sm text-muted-foreground">
              격일제 규칙 적용: 연장·야간·휴일 50% 가산 + 주휴수당(월 174시간 캡) + 유급휴일수당(공휴일 {coachPaySummary.holidayCount}일)
              + 연차수당 + 교육·회의. 1일 소정근로·주휴 대상 설정은 주거코치 근무표 탭에서 관리합니다.
            </p>
          </div>
          <div className="border border-border rounded-xl overflow-x-auto">
            <table className="w-full text-sm whitespace-nowrap">
              <thead className="bg-muted/60 text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 text-left font-medium">코치</th>
                  <th className="px-3 py-2 text-right font-medium">근무</th>
                  <th className="px-3 py-2 text-right font-medium">근로</th>
                  <th className="px-3 py-2 text-right font-medium">연차</th>
                  <th className="px-3 py-2 text-right font-medium">기본급</th>
                  <th className="px-3 py-2 text-right font-medium">연장</th>
                  <th className="px-3 py-2 text-right font-medium">야간</th>
                  <th className="px-3 py-2 text-right font-medium">휴일근로</th>
                  <th className="px-3 py-2 text-right font-medium">주휴</th>
                  <th className="px-3 py-2 text-right font-medium">유급휴일</th>
                  <th className="px-3 py-2 text-right font-medium">연차수당</th>
                  <th className="px-3 py-2 text-right font-medium">추가</th>
                  <th className="px-4 py-2 text-right font-medium">총급여</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {coachPaySummary.rows.map((row) => (
                  <tr key={row.coachId} className="bg-card">
                    <td className="px-4 py-2 font-medium text-foreground">
                      {row.coachName}
                      {!row.weeklyRestEligible && (
                        <span className="ml-1.5 text-xs text-muted-foreground">(주휴 제외)</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right text-muted-foreground">{row.workDays}일</td>
                    <td className="px-3 py-2 text-right">{row.workHours}h</td>
                    <td className="px-3 py-2 text-right">{row.annualLeaveDays}일</td>
                    <td className="px-3 py-2 text-right">{row.basePay.toLocaleString()}</td>
                    <td className="px-3 py-2 text-right">{row.overtimePay.toLocaleString()}</td>
                    <td className="px-3 py-2 text-right">{row.nightPay.toLocaleString()}</td>
                    <td className="px-3 py-2 text-right">{row.holidayWorkPay.toLocaleString()}</td>
                    <td className="px-3 py-2 text-right">{row.weeklyRestPay.toLocaleString()}</td>
                    <td className="px-3 py-2 text-right">{row.paidHolidayPay.toLocaleString()}</td>
                    <td className="px-3 py-2 text-right">{row.annualLeavePay.toLocaleString()}</td>
                    <td className="px-3 py-2 text-right">{row.extraPay.toLocaleString()}</td>
                    <td className="px-4 py-2 text-right font-semibold text-foreground">{row.totalPay.toLocaleString()}원</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-muted/40 font-semibold text-foreground">
                  <td className="px-4 py-2.5" colSpan={12}>합계</td>
                  <td className="px-4 py-2.5 text-right text-primary">{coachPaySummary.totalPay.toLocaleString()}원</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {summary.entries.length > 0 && (
        <div className="border border-border rounded-xl overflow-hidden">
          <div className="px-4 py-2 bg-muted/60">
            <span className="text-xs font-semibold text-muted-foreground">상세 기록</span>
          </div>
          <div className="divide-y divide-border max-h-72 overflow-y-auto custom-scrollbar">
            {summary.entries.map((entry) => {
              const wage = resolveRate(entry.workerId, rateSheet.values);
              const isMarker = entry.dayType && entry.dayType !== "work";
              return (
                <div key={`${entry.source}-${entry.id}`} className="grid gap-2 px-4 py-3 text-sm sm:grid-cols-[1fr_auto]">
                  <div>
                    <div className="font-medium text-foreground">
                      {entry.date} · {entry.workerName} · {entry.service}
                      {isMarker && ` (${HOUSE_COACH_DAY_TYPE_LABELS[entry.dayType!] ?? entry.dayType})`}
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      {isMarker
                        ? (entry.dayType === "education"
                          ? `교육·회의 ${Math.round(((entry.educationMinutes ?? 0) / 60) * 100) / 100}h — 추가급여로 지급`
                          : "시간 집계 없음 — 주거코치 월급여에 반영")
                        : `원시간 ${entry.rawHours}h · 휴게 ${entry.breakHours}h`}
                    </div>
                  </div>
                  {!isMarker && (
                    <div className="text-xs text-muted-foreground sm:text-right">
                      기본 {entry.basicHours}h · 연장 {entry.overtimeBonusHours ?? 0}h · 야간 {entry.nightBonusHours}h · 휴일 {entry.holidayBonusHours}h
                      <span className="ml-1 font-medium text-foreground">
                        → {(Math.round(entry.totalPayableHours * wage)).toLocaleString()}원
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
