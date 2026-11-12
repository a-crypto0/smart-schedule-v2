// src/features/settings/components/CareRosterFormSection.tsx
// 급여명세서 화면의 "돌봄 근무표 양식" — 센터 엑셀 양식과 같은 산식의 계산표와 xlsx 저장.
// 계산은 domain/payroll/careRosterForm, 칸 배치는 careRosterXlsx가 맡는다.
"use client";
import { useMemo } from "react";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/Button";
import type { PayrollSummary } from "@/domain/payroll/payroll";
import { buildCareRoster } from "@/domain/payroll/careRosterForm";
import { resolveRate, type RateSheetValues } from "@/domain/payroll/rateSheet";

interface Props {
  summary: PayrollSummary;
  year: number;
  month: number;
  rateSheet: RateSheetValues;
}

const won = (value: number) => value.toLocaleString();

export function CareRosterFormSection({ summary, year, month, rateSheet }: Props) {
  const roster = useMemo(() => buildCareRoster({
    entries: summary.entries,
    year,
    month,
    holidayDates: summary.monthHolidayDates ?? [],
    rateFor: (workerId) => resolveRate(workerId, rateSheet),
  }), [summary, year, month, rateSheet]);

  async function downloadXlsx() {
    if (roster.rows.length === 0) {
      toast.error("이번 달 돌봄코치·일용근로 근무가 없습니다.");
      return;
    }
    const { buildCareRosterXlsx, careRosterFileName } = await import("@/domain/payroll/careRosterXlsx");
    const bytes = buildCareRosterXlsx(roster);
    const blob = new Blob([bytes as BlobPart], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = careRosterFileName(year, month);
    link.click();
    URL.revokeObjectURL(url);
    toast.success("돌봄 근무표 엑셀 파일을 내려받았습니다.");
  }

  if (roster.rows.length === 0) return null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h4 className="text-base font-semibold text-foreground">돌봄 근무표 양식</h4>
          <p className="text-sm text-muted-foreground">
            센터 엑셀 근무표와 같은 계산입니다 — 근무 1건 8시간 초과분은 연장, 공휴일 근무는 휴일 가산(시급의 50%, 원 단위 올림).
            주휴·유급휴일·연차수당은 엑셀 파일의 노란 칸에 직접 적습니다.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={downloadXlsx}>
          엑셀 근무표 저장 (.xlsx)
        </Button>
      </div>
      <div className="border border-border rounded-xl overflow-x-auto">
        <table className="w-full text-sm whitespace-nowrap">
          <thead className="bg-muted/60 text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-2 text-left font-medium">담당</th>
              <th className="px-3 py-2 text-left font-medium">구분</th>
              <th className="px-3 py-2 text-right font-medium">근무일수</th>
              <th className="px-3 py-2 text-right font-medium">근로시간</th>
              <th className="px-3 py-2 text-right font-medium">기본급</th>
              <th className="px-3 py-2 text-right font-medium">연장근로</th>
              <th className="px-3 py-2 text-right font-medium">야간근로</th>
              <th className="px-3 py-2 text-right font-medium">휴일근로</th>
              <th className="px-4 py-2 text-right font-medium">합계</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {roster.rows.map((row) => (
              <tr key={`${row.service}-${row.workerId}-${row.lineIndex}`} className="bg-card">
                <td className="px-4 py-2 font-medium text-foreground">
                  {row.workerName}
                  {row.lineIndex > 0 && <span className="ml-1 text-xs text-muted-foreground">(같은 날 추가 근무)</span>}
                </td>
                <td className="px-3 py-2 text-muted-foreground">{row.label}</td>
                <td className="px-3 py-2 text-right">{row.pay.workDays}일</td>
                <td className="px-3 py-2 text-right">{row.pay.hours}h</td>
                <td className="px-3 py-2 text-right">{won(row.pay.basePay)}</td>
                <td className="px-3 py-2 text-right">{won(row.pay.overtimePay)}</td>
                <td className="px-3 py-2 text-right">{won(row.pay.nightPay)}</td>
                <td className="px-3 py-2 text-right">{won(row.pay.holidayPay)}</td>
                <td className="px-4 py-2 text-right font-semibold text-foreground">{won(row.pay.total)}원</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-muted/40 font-semibold text-foreground">
              <td className="px-4 py-2.5" colSpan={2}>합계</td>
              <td className="px-3 py-2.5 text-right">{roster.total.workDays}일</td>
              <td className="px-3 py-2.5 text-right">{roster.total.hours}h</td>
              <td className="px-3 py-2.5 text-right">{won(roster.total.basePay)}</td>
              <td className="px-3 py-2.5 text-right">{won(roster.total.overtimePay)}</td>
              <td className="px-3 py-2.5 text-right">{won(roster.total.nightPay)}</td>
              <td className="px-3 py-2.5 text-right">{won(roster.total.holidayPay)}</td>
              <td className="px-4 py-2.5 text-right text-primary">{won(roster.total.total)}원</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
