// src/components/calendar/VoucherAutoFillPanel.tsx
// 바우처 조정 제안 — 이미 로드된 그 달 근무를 바우처(활동지원=시간, 장기요양=금액)와
// 대조해 부족/잔여를 계산하고, 과거 조정 이력대로 근무 추가/축소를 제안한다.
// (전제: 사용자가 먼저 패턴 적용/지난달 복사로 근무를 채워둔 상태에서 연다.)
"use client";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { buildVoucherFillPlan } from "@/utils/voucherAutoFill";
import { deleteSchedulesBatch, saveSchedulesBatch } from "@/services/schedule.service";
import { fetchUnitPricesByYear } from "@/services/unit-price.service";
import toast from "react-hot-toast";
import type { Client, Holiday, Pattern, Schedule, UnitPrice } from "@/types";

interface Props {
  year: number;
  month: number; // 1~12
  holidaySet: Set<string>;
  holidays: Holiday[];
  clients: Client[];
  selectedClientIds: string[];
  /** 화면에 로드된 이번 달(±1일) 근무 */
  currentSchedules: Schedule[];
  /** 과거 근무 (조정 이력 학습용) */
  historicalSchedules: Schedule[];
  patterns: Pattern[];
  onClose: () => void;
}

function fmtHours(h: number): string {
  const r = Math.round(h * 10) / 10;
  return r % 1 === 0 ? String(r) : r.toFixed(1);
}
function fmtWon(n: number): string {
  return `${Math.round(n).toLocaleString()}원`;
}

export function VoucherAutoFillPanel({
  year,
  month,
  holidaySet,
  holidays,
  clients,
  selectedClientIds,
  currentSchedules,
  historicalSchedules,
  patterns,
  onClose,
}: Props) {
  const [unitPrices, setUnitPrices] = useState<UnitPrice[]>([]);
  const [loading, setLoading] = useState(true);
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchUnitPricesByYear(year)
      .then((prices) => { if (active) setUnitPrices(prices); })
      .catch(() => { if (active) toast.error("단가표를 불러오지 못했습니다."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [year]);

  const targetClients = useMemo(
    () => (selectedClientIds.length > 0
      ? clients.filter((c) => selectedClientIds.includes(c.id))
      : clients),
    [clients, selectedClientIds],
  );

  const monthPrefix = `${year}-${String(month).padStart(2, "0")}-`;
  const monthHolidayNames = useMemo(
    () => holidays.filter((h) => h.date.startsWith(monthPrefix)).map((h) => h.name),
    [holidays, monthPrefix],
  );

  const plan = useMemo(
    () =>
      buildVoucherFillPlan({
        clients: targetClients,
        year,
        month,
        currentSchedules,
        historySchedules: historicalSchedules,
        patterns,
        holidaySet,
        monthHolidayNames,
        unitPrices,
      }),
    [targetClients, year, month, currentSchedules, historicalSchedules, patterns, holidaySet, monthHolidayNames, unitPrices],
  );

  // 제안이 있는(추가/축소) 또는 부족·초과가 있는 대상자만 표시
  const rows = useMemo(
    () =>
      plan.byClient
        .filter((s) =>
          s.suggestedAddCount > 0 ||
          s.suggestedRemoveCount > 0 ||
          (s.activityRemainingHours !== undefined && Math.abs(s.activityRemainingHours) >= 0.5) ||
          (s.ltcRemainingAmount !== undefined && Math.abs(s.ltcRemainingAmount) >= 1))
        .sort((a, b) => a.clientName.localeCompare(b.clientName, "ko")),
    [plan.byClient],
  );

  const handleApply = async () => {
    if (plan.items.length === 0 && plan.removals.length === 0) {
      toast.error("적용할 제안이 없습니다.");
      return;
    }
    setApplying(true);
    try {
      if (plan.items.length > 0) {
        // 서버(/api/schedules)가 clientName·hours·bonusHours를 재산출하므로 초과 필드는 무시된다.
        await saveSchedulesBatch(plan.items);
      }
      if (plan.removals.length > 0) {
        await deleteSchedulesBatch(plan.removals.map((s) => s.id));
      }
      toast.success(
        `제안을 적용했습니다.` +
        (plan.items.length > 0 ? ` 추가 ${plan.items.length}건` : "") +
        (plan.removals.length > 0 ? ` 축소 ${plan.removals.length}건` : ""),
      );
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : "알 수 없는 오류";
      toast.error(`적용 중 오류: ${message}`);
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="fixed inset-y-0 right-0 w-96 max-w-[92vw] bg-white shadow-2xl border-l z-40 flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b">
        <h3 className="text-sm font-semibold text-gray-800">
          바우처 조정 제안 — {year}년 {month}월
        </h3>
        <button onClick={onClose} aria-label="닫기" className="w-11 h-11 -mr-2 flex items-center justify-center text-gray-400 hover:text-gray-600 text-lg leading-none">×</button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        <p className="text-xs text-gray-500 leading-relaxed">
          현재 화면에 로드된 근무를 바우처와 대조해 <strong>부족·잔여</strong>를 계산하고,
          과거 근무에서 <strong>패턴을 벗어난 조정</strong>을 학습해 빈 날짜에 근무 추가를,
          한도 초과 시 조정된 근무 축소를 제안합니다.
          먼저 <strong>패턴 적용/지난달 복사</strong>로 근무를 채운 뒤 사용하세요.
        </p>

        {loading ? (
          <p className="text-xs text-gray-400 text-center py-8">단가표를 불러오는 중...</p>
        ) : rows.length === 0 ? (
          <p className="text-xs text-gray-400 text-center py-8">
            부족·잔여가 있는 대상자가 없습니다.
          </p>
        ) : (
          <div className="space-y-2">
            {rows.map((s) => (
              <div key={s.clientId} className="rounded-lg border border-gray-200 px-3 py-2 text-sm">
                <div className="font-medium text-gray-800">{s.clientName}</div>
                {s.activityRemainingHours !== undefined && (
                  <div className="text-xs mt-1 flex justify-between">
                    <span className="text-gray-500">활동지원 시간</span>
                    <span className={s.activityRemainingHours < 0 ? "text-red-500 font-medium" : "text-green-600 font-medium"}>
                      {s.activityRemainingHours < 0
                        ? `${fmtHours(-s.activityRemainingHours)}h 초과`
                        : `${fmtHours(s.activityRemainingHours)}h 남음`}
                    </span>
                  </div>
                )}
                {s.ltcRemainingAmount !== undefined && (
                  <div className="text-xs mt-0.5 flex justify-between">
                    <span className="text-gray-500">장기요양 금액</span>
                    <span className={s.ltcRemainingAmount < 0 ? "text-red-500 font-medium" : "text-green-600 font-medium"}>
                      {s.ltcRemainingAmount < 0
                        ? `${fmtWon(-s.ltcRemainingAmount)} 초과`
                        : `${fmtWon(s.ltcRemainingAmount)} 남음`}
                    </span>
                  </div>
                )}
                <div className="text-xs mt-1 flex gap-3">
                  {s.suggestedAddCount > 0 && <span className="text-green-600">추가 {s.suggestedAddCount}건</span>}
                  {s.suggestedRemoveCount > 0 && <span className="text-red-500">축소 {s.suggestedRemoveCount}건</span>}
                  {s.noHistory && s.suggestedAddCount === 0 && (
                    <span className="text-gray-400">과거 조정 이력 없음 — 수동 조정</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="border-t px-4 py-3 space-y-2">
        <div className="text-xs text-gray-600 flex flex-wrap gap-x-3 gap-y-1">
          <span>추가 예정: <strong className="text-green-600">{plan.items.length}건</strong></span>
          {plan.removals.length > 0 && <span>축소 예정: <strong className="text-red-500">{plan.removals.length}건</strong></span>}
          {plan.conflicts > 0 && <span>겹침 제외: <strong className="text-gray-500">{plan.conflicts}건</strong></span>}
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={onClose} className="flex-1">취소</Button>
          <Button size="sm" onClick={handleApply} disabled={loading || applying || (plan.items.length === 0 && plan.removals.length === 0)} className="flex-1">
            {applying ? "적용 중..." : "제안 적용"}
          </Button>
        </div>
      </div>
    </div>
  );
}
