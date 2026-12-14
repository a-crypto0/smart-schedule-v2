// src/features/settings/components/PayrollPanel.tsx
"use client";
import { useEffect, useMemo, useState } from "react";
import { RateControlBar } from "@/features/settings/components/RateControlBar";
import { MonthlyReportHeader } from "@/features/settings/components/ReportStatus";
import { useMonthlyRateSheet } from "@/features/settings/components/useMonthlyRateSheet";
import { useMonthlyReport } from "@/features/settings/hooks/useMonthlyReport";
import { fetchPayrollSummary } from "@/services/report.service";
import { subscribeHouseCoachConfig } from "@/services/house-coach.service";
import { applyPayrollRates, summarizePayroll, type PayrollSummary } from "@/domain/payroll/payroll";
import { buildPayrollCsv } from "@/domain/payroll/payrollCsv";
import { CoachPayrollTable, PayrollEntryList, PayrollPayTable } from "@/features/settings/components/PayrollTables";
import { useCoachPayroll } from "@/features/settings/hooks/useCoachPayroll";
import type { HouseCoachConfig } from "@/types";
import toast from "react-hot-toast";
import { downloadTextFile } from "@/utils/downloadTextFile";

const EMPTY_PAYROLL_SUMMARY: PayrollSummary = summarizePayroll({
  schedules: [],
  houseCoachShifts: [],
  holidaySet: new Set(),
});

const HOURS_CARDS = [
  ["기본시간", "basicHours"], ["연장가산", "overtimeBonusHours"], ["야간가산", "nightBonusHours"],
  ["휴일가산", "holidayBonusHours"], ["지급환산", "totalPayableHours"],
] as const satisfies ReadonlyArray<readonly [string, keyof PayrollSummary["total"]]>;

export function PayrollPanel() {
  // 월 요약은 서버 캐시(/api/reports/payroll)에서 가져온다 — 월 전체 schedules 직접 구독 제거.
  const report = useMonthlyReport(fetchPayrollSummary, "급여");
  const { year, month, loading } = report;
  // 화면 달 요약이 없으면(달 이동 중·실패) 빈 요약으로 계산만 하고 숫자는 "—"로 둔다(A6-002).
  const shown = report.summary !== null;
  const summary = report.summary ?? EMPTY_PAYROLL_SUMMARY;
  const [coachConfig, setCoachConfig] = useState<HouseCoachConfig | null>(null);

  useEffect(() => subscribeHouseCoachConfig(setCoachConfig), []);
  // 급여 파라미터는 관리자만 읽는 문서(설계 D3-06) — 옮기기 전에는 프리셋 문서의 옛 사본.
  const coachPay = useCoachPayroll(coachConfig);

  const rateSheet = useMonthlyRateSheet("payroll", year, month);

  // 급여 표·'총 월 지급액'·CSV·주거코치 표가 한 계산에서 나온다 — 주거코치 줄은 8항목 합(설계 D6-09).
  const paySummary = useMemo(
    () => applyPayrollRates(summary, rateSheet.values, coachPay),
    [summary, rateSheet.values, coachPay],
  );

  function downloadCsv() {
    // 단추가 막혀 있어도 한 번 더 막는다 — 새 달 제목에 옛 달 시간이나 옛 달 시급이 든 명세서가 나가면 안 된다.
    if (!report.ready || !rateSheet.loaded || !coachPay) return;
    if (summary.entries.length === 0) {
      toast.error("내보낼 급여명세서 데이터가 없습니다.");
      return;
    }
    const csv = buildPayrollCsv(summary, { year, month }, { sheet: rateSheet.values, coachConfig: coachPay });
    downloadTextFile(`\uFEFF${csv}`, `payroll-${year}-${String(month).padStart(2, "0")}.csv`);
    toast.success("급여명세서 CSV를 다운로드했습니다.");
  }

  const hoursText = (value: number | undefined) => (shown ? `${value ?? 0}h` : "—");

  return (
    <div className="space-y-6">
      <MonthlyReportHeader
        title="급여명세서"
        description="돌봄코치, 일용근로, 주거코치 근무의 환산 시간을 집계하고 급여 종류별 시급으로 월급을 계산합니다"
        subject="급여"
        report={report}
      />

      <RateControlBar
        defaultRate={rateSheet.defaultRate}
        onDefaultRateChange={rateSheet.setDefaultRate}
        defaultRateLabel="기본 시급"
        totalLabel="총 월 지급액"
        totalAmount={shown && rateSheet.loaded && coachPay ? paySummary.totalPay : null}
        dirty={rateSheet.dirty}
        saving={rateSheet.saving}
        canDownloadCsv={report.ready && rateSheet.loaded && coachPay !== null && summary.entries.length > 0}
        onSave={rateSheet.save}
        onDownloadCsv={downloadCsv}
        showLoadPreviousMonth={rateSheet.isEmpty}
        loadingPreviousMonth={rateSheet.loadingPrev}
        onLoadPreviousMonth={rateSheet.loadPreviousMonth}
      />

      <div className="grid gap-3 sm:grid-cols-5">
        {HOURS_CARDS.map(([label, key]) => (
          <div key={key} className="rounded-lg border border-border p-3">
            <p className="settings-label">{label}</p>
            <p className="mt-1 text-xl font-semibold text-foreground">{hoursText(summary.total[key])}</p>
          </div>
        ))}
      </div>

      {shown && (
        <p className="text-sm text-muted-foreground">
          {loading ? "불러오는 중…" : `대상 기록 ${summary.entries.length}건 · 직원 ${summary.rows.length}명`}
        </p>
      )}

      <PayrollPayTable
        pay={paySummary}
        total={summary.total}
        emptyText={shown
          ? "이번 달 급여명세서 대상 근무가 없습니다."
          : loading ? "불러오는 중…" : "이 달 급여 데이터를 불러오지 못했습니다. 위의 '다시 시도'를 눌러 주세요."}
        rateInputs={rateSheet.rateInputs}
        onRateChange={rateSheet.setRate}
        defaultRate={rateSheet.values.defaultRate}
      />

      <CoachPayrollTable coach={paySummary.coach} />

      <PayrollEntryList entries={summary.entries} sheet={rateSheet.values} />
    </div>
  );
}
