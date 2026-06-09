"use client";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { subscribeHouseCoachShiftsByMonth } from "@/services/house-coach.service";
import { buildHolidaySet, subscribeHolidaysByYear } from "@/services/holiday.service";
import { subscribeSchedulesByMonth } from "@/services/schedule.service";
import { buildPayrollCsv, summarizePayroll } from "@/utils/payroll";
import type { Holiday, HouseCoachShift, Schedule } from "@/types";
import toast from "react-hot-toast";

export function PayrollPanel() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [houseCoachShifts, setHouseCoachShifts] = useState<HouseCoachShift[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);

  useEffect(() => subscribeSchedulesByMonth(year, month, setSchedules), [year, month]);
  useEffect(() => subscribeHouseCoachShiftsByMonth(year, month, setHouseCoachShifts), [year, month]);
  useEffect(() => subscribeHolidaysByYear(year, setHolidays), [year]);

  const summary = useMemo(() => summarizePayroll({
    schedules,
    houseCoachShifts,
    holidaySet: buildHolidaySet(holidays),
  }), [schedules, houseCoachShifts, holidays]);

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
    const csv = buildPayrollCsv(summary, { year, month });
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `payroll-${year}-${String(month).padStart(2, "0")}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success("급여명세서 CSV를 다운로드했습니다.");
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-lg font-semibold text-foreground">급여명세서</h3>
          <p className="text-sm text-muted-foreground mt-0.5">
            돌봄코치, 일용근로, 주거코치 근무의 기본·야간·휴일 환산 시간을 집계합니다
          </p>
        </div>
        <div className="flex items-center gap-2">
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
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-lg border border-border p-3">
          <p className="settings-label">기본시간</p>
          <p className="mt-1 text-xl font-semibold text-foreground">{summary.total.basicHours}h</p>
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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          대상 기록 {summary.entries.length}건 · 직원 {summary.rows.length}명
        </p>
        <Button type="button" size="sm" onClick={downloadCsv}>
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v12m0 0l4-4m-4 4l-4-4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" />
          </svg>
          CSV 다운로드
        </Button>
      </div>

      <div className="border border-border rounded-xl overflow-hidden">
        {summary.rows.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            이번 달 급여명세서 대상 근무가 없습니다.
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-muted/60 text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2 text-left font-medium">직원</th>
                <th className="px-4 py-2 text-right font-medium">건수</th>
                <th className="px-4 py-2 text-right font-medium">기본</th>
                <th className="px-4 py-2 text-right font-medium">야간</th>
                <th className="px-4 py-2 text-right font-medium">휴일</th>
                <th className="px-4 py-2 text-right font-medium">지급환산</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {summary.rows.map((row) => (
                <tr key={row.workerId} className="bg-card">
                  <td className="px-4 py-3 font-medium text-foreground">{row.workerName}</td>
                  <td className="px-4 py-3 text-right text-muted-foreground">{row.entryCount}</td>
                  <td className="px-4 py-3 text-right">{row.basicHours}h</td>
                  <td className="px-4 py-3 text-right">{row.nightBonusHours}h</td>
                  <td className="px-4 py-3 text-right">{row.holidayBonusHours}h</td>
                  <td className="px-4 py-3 text-right font-semibold text-foreground">{row.totalPayableHours}h</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {summary.entries.length > 0 && (
        <div className="border border-border rounded-xl overflow-hidden">
          <div className="px-4 py-2 bg-muted/60">
            <span className="text-xs font-semibold text-muted-foreground">상세 기록</span>
          </div>
          <div className="divide-y divide-border max-h-72 overflow-y-auto custom-scrollbar">
            {summary.entries.map((entry) => (
              <div key={`${entry.source}-${entry.id}`} className="grid gap-2 px-4 py-3 text-sm sm:grid-cols-[1fr_auto]">
                <div>
                  <div className="font-medium text-foreground">
                    {entry.date} · {entry.workerName} · {entry.service}
                  </div>
                  <div className="text-xs text-muted-foreground mt-0.5">
                    원시간 {entry.rawHours}h · 휴게 {entry.breakHours}h
                  </div>
                </div>
                <div className="text-xs text-muted-foreground sm:text-right">
                  기본 {entry.basicHours}h · 야간 {entry.nightBonusHours}h · 휴일 {entry.holidayBonusHours}h
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
