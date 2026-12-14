// src/features/calendar/components/VoucherAutoFillPanel.tsx
// 바우처 조정 제안 — 이미 로드된 그 달 근무를 3개 바우처(활동지원=시간, 장기요양=금액,
// 돌봄코치=시간·연간+월60h)와 대조해 부족/잔여를 계산하고, 과거 조정 이력대로 근무 추가를,
// 초과 시 대상자별 전략(자부담 전환 / 여유 바우처 재배치 / 축소)을 제안한다.
// (전제: 사용자가 먼저 패턴 적용/지난달 복사로 근무를 채워둔 상태에서 연다.)
"use client";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { describeSoftDailyLimitHits } from "@/domain/schedule/dailyLimitWarning";
import { buildVoucherFillPlan, type ShortfallStrategy, type VoucherFillPlan, type VoucherStatus } from "@/domain/voucher/voucherAutoFill";
import { deleteSchedulesBatch, saveSchedulesBatch } from "@/services/schedule.service";
import { fetchUnitPricesByYear } from "@/services/unit-price.service";
import { validateScheduleInput } from "@/domain/schedule/scheduleValidation";
import { serviceChangedWriteInput } from "@/domain/schedule/scheduleWriteInput";
import { scheduleErrorMessage } from "@/domain/schedule/scheduleErrorMessage";
import toast from "react-hot-toast";
import type { Client, Holiday, Pattern, Schedule, UnitPrice } from "@/types";
import { fmt } from "@/features/calendar/components/summary/summaryShared";

interface Props {
  year: number;
  month: number; // 1~12
  holidaySet: Set<string>;
  holidays: Holiday[];
  clients: Client[];
  selectedClientIds: string[];
  currentSchedules: Schedule[];
  historicalSchedules: Schedule[];
  historicalLoading: boolean;
  historicalLoadFailed: boolean;
  patterns: Pattern[];
  onOpenAutoRoster: () => void;
  onClose: () => void;
}

const STRATEGY_LABELS: Record<ShortfallStrategy, string> = {
  selfPay: "자부담 전환",
  reallocate: "여유 바우처 재배치",
  trim: "근무 축소",
};

function fmtRemaining(v: VoucherStatus): string {
  const r = v.remaining;
  if (v.unit === "won") {
    return r < 0 ? `${Math.round(-r).toLocaleString()}원 초과` : `${Math.round(r).toLocaleString()}원 남음`;
  }
  return r < 0 ? `${fmt(-r)}h 초과` : `${fmt(r)}h 남음`;
}

/** 적용 결과의 건수 — "추가 N건 변경 N건 축소 N건" 중 있는 것만. */
function planCounts(plan: VoucherFillPlan): string {
  return [
    plan.additions.length > 0 ? `추가 ${plan.additions.length}건` : "",
    plan.conversions.length > 0 ? `변경 ${plan.conversions.length}건` : "",
    plan.removals.length > 0 ? `축소(지우기) ${plan.removals.length}건` : "",
  ].filter(Boolean).join(" · ");
}

/**
 * 적용 전 확인(설계 D9-02) — 제안은 근무를 지운 뒤 저장해 '방금 만든 근무 지우기'로 되돌릴 수 없다(지운 근무를 다시 저장하면 판정이
 * 다시 돈다). 그래서 다른 여러 건 만들기와 달리 끝 안내의 지우기 단추 대신 보내기 전에 묻는다.
 */
function confirmVoucherApply(plan: VoucherFillPlan): boolean {
  return window.confirm(`바우처 조정 제안을 실제 근무에 바로 반영합니다.\n${planCounts(plan)}\n적용한 뒤에는 한 번에 되돌릴 수 없습니다. 적용할까요?`);
}

export function VoucherAutoFillPanel({
  year, month, holidaySet, holidays, clients, selectedClientIds,
  currentSchedules, historicalSchedules, historicalLoading, historicalLoadFailed, patterns, onOpenAutoRoster, onClose,
}: Props) {
  const [unitPrices, setUnitPrices] = useState<UnitPrice[]>([]);
  const [loading, setLoading] = useState(true);
  const [priceLoadFailed, setPriceLoadFailed] = useState(false);
  const [applying, setApplying] = useState(false);
  const [strategyByClient, setStrategyByClient] = useState<Record<string, ShortfallStrategy>>({});

  useEffect(() => {
    let active = true;
    setLoading(true);
    setPriceLoadFailed(false);
    fetchUnitPricesByYear(year)
      .then((prices) => { if (active) setUnitPrices(prices); })
      .catch(() => { if (active) { setPriceLoadFailed(true); toast.error("단가표를 불러오지 못했습니다."); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [year]);

  const targetClients = useMemo(
    () => (selectedClientIds.length > 0 ? clients.filter((c) => selectedClientIds.includes(c.id)) : clients),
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
        clients: targetClients, year, month,
        currentSchedules, historySchedules: historicalSchedules, patterns,
        holidaySet, monthHolidayNames, unitPrices, strategyByClient,
      }),
    [targetClients, year, month, currentSchedules, historicalSchedules, patterns, holidaySet, monthHolidayNames, unitPrices, strategyByClient],
  );

  const rows = useMemo(
    () =>
      plan.byClient
        .filter((s) =>
          s.suggestedAddCount > 0 || s.suggestedConvertCount > 0 || s.suggestedRemoveCount > 0 ||
          s.hasOver ||
          s.vouchers.some((v) => (v.unit === "hours" ? Math.abs(v.remaining) >= 0.5 : Math.abs(v.remaining) >= 1)))
        .sort((a, b) => a.clientName.localeCompare(b.clientName, "ko")),
    [plan.byClient],
  );

  const handleApply = async () => {
    if (historicalLoading || historicalLoadFailed || loading || priceLoadFailed) return;
    if (plan.additions.length === 0 && plan.conversions.length === 0 && plan.removals.length === 0) {
      toast.error("적용할 제안이 없습니다.");
      return;
    }
    if (!confirmVoucherApply(plan)) return;
    setApplying(true);
    try {
      // 추가 + 서비스 변경(같은 id update)을 한 번에 저장 — 서버가 clientName/hours/가산 재산출.
      // 서비스 변경은 다시 저장이라 2인 동시 지원 표시를 바꿀 서비스도 2인 지원이 될 때만 싣는다(A2-006).
      const conversionWrites = plan.conversions.map((c) => ({
        id: c.schedule.id,
        ...serviceChangedWriteInput(c.schedule, c.toService),
      }));
      // 전량 입력 검증을 삭제보다 먼저 한다. 무효한 제안 때문에 축소만 반영되면 안 된다.
      const writes = [...plan.additions, ...conversionWrites].map(validateScheduleInput);
      // 삭제를 먼저 한다. 추가가 성공한 뒤 삭제가 실패하면 롤백이 없어, 사용자가
      // "아무것도 안 됐다"고 보고 다시 누르면 추가분만 중복으로 쌓였다.
      // 순서를 뒤집으면 중간 실패의 결과가 "일부 축소만 반영"이라 재실행이 안전하다.
      if (plan.removals.length > 0) {
        await deleteSchedulesBatch(plan.removals.map((s) => s.id));
      }
      if (writes.length > 0) {
        await saveSchedulesBatch(writes);
      }
      toast.success(`제안을 적용했습니다. ${planCounts(plan)}`);
      onClose();
    } catch (error) {
      toast.error(scheduleErrorMessage(error, "제안 적용 중 오류가 발생했습니다. 실제 근무표를 확인해주세요."));
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="fixed inset-y-0 right-0 w-96 max-w-[92vw] bg-white shadow-2xl border-l z-40 flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b">
        <h3 className="text-sm font-semibold text-gray-800">바우처 조정 제안 — {year}년 {month}월</h3>
        <button onClick={onClose} aria-label="닫기" className="w-11 h-11 -mr-2 flex items-center justify-center text-gray-400 hover:text-gray-600 text-lg leading-none">×</button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        <p className="text-xs text-gray-500 leading-relaxed">
          현재 로드된 근무를 <strong>활동지원·장기요양·돌봄코치</strong> 바우처와 대조해 부족·잔여를 계산합니다.
          잔여는 실제 근무의 조정 방식으로 채우고, <strong>초과분은 대상자마다</strong> 자부담 전환·여유 바우처 재배치·축소 중 선택하세요.
          먼저 <strong>패턴 적용/지난달 복사</strong>로 근무를 채운 뒤 사용하세요.
        </p>
        <Button variant="secondary" size="sm" onClick={onOpenAutoRoster}>AI로 조정안 만들기</Button>
        {historicalLoadFailed && <p role="alert" className="text-xs text-destructive">지난 사용량을 불러오지 못해 잔여 배정을 확인할 수 없습니다. 패널을 닫고 다시 열어주세요.</p>}
        {priceLoadFailed && <p role="alert" className="text-xs text-destructive">단가표를 불러오지 못해 제안을 적용할 수 없습니다. 패널을 닫고 다시 열어주세요.</p>}

        {loading || historicalLoading ? (
          <p className="text-xs text-gray-400 text-center py-8">단가표를 불러오는 중...</p>
        ) : rows.length === 0 ? (
          <p className="text-xs text-gray-400 text-center py-8">부족·잔여가 있는 대상자가 없습니다.</p>
        ) : (
          <div className="space-y-2">
            {rows.map((s) => (
              <div key={s.clientId} className="rounded-lg border border-gray-200 px-3 py-2 text-sm">
                <div className="font-medium text-gray-800">{s.clientName}</div>
                {s.vouchers.map((v) => (
                  <div key={v.kind} className="text-xs mt-1 flex justify-between">
                    <span className="text-gray-500">{v.label}</span>
                    <span className={v.remaining < 0 ? "text-red-500 font-medium" : "text-green-600 font-medium"}>
                      {fmtRemaining(v)}
                    </span>
                  </div>
                ))}
                {s.hasOver && (
                  <div className="mt-2 flex items-center gap-2">
                    <span className="text-xs text-gray-500 shrink-0">초과 처리</span>
                    <select
                      value={s.strategy}
                      onChange={(e) => setStrategyByClient((prev) => ({ ...prev, [s.clientId]: e.target.value as ShortfallStrategy }))}
                      className="form-select text-xs flex-1 h-8 py-0"
                      aria-label={`${s.clientName} 초과 처리 방식`}
                    >
                      <option value="selfPay">{STRATEGY_LABELS.selfPay}</option>
                      <option value="reallocate">{STRATEGY_LABELS.reallocate}</option>
                      <option value="trim">{STRATEGY_LABELS.trim}</option>
                    </select>
                  </div>
                )}
                <div className="text-xs mt-1 flex gap-3">
                  {s.suggestedAddCount > 0 && <span className="text-green-600">추가 {s.suggestedAddCount}건</span>}
                  {s.suggestedConvertCount > 0 && <span className="text-blue-600">변경 {s.suggestedConvertCount}건</span>}
                  {s.suggestedRemoveCount > 0 && <span className="text-red-500">축소 {s.suggestedRemoveCount}건</span>}
                  {s.noHistory && s.suggestedAddCount === 0 && !s.hasOver && (
                    <span className="text-gray-400">과거 조정 이력 없음 — 수동 조정</span>
                  )}
                </div>
                {s.pairSupportKeptCount > 0 && (
                  <p className="text-xs mt-1 text-amber-700">
                    2인 동시 지원 근무 {s.pairSupportKeptCount}건은 바꾸지 않아 초과가 남습니다. 근무 창에서 직접 조정하세요.
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="border-t px-4 py-3 space-y-2">
        <div className="text-xs text-gray-600 flex flex-wrap gap-x-3 gap-y-1">
          {plan.additions.length > 0 && <span>추가: <strong className="text-green-600">{plan.additions.length}건</strong></span>}
          {plan.conversions.length > 0 && <span>변경: <strong className="text-blue-600">{plan.conversions.length}건</strong></span>}
          {plan.removals.length > 0 && <span>축소: <strong className="text-red-500">{plan.removals.length}건</strong></span>}
          {plan.conflicts > 0 && <span>겹침 제외: <strong className="text-gray-500">{plan.conflicts}건</strong></span>}
        </div>
        {plan.softLimitHits.length > 0 && (
          <p className="rounded bg-amber-50 border border-amber-200 px-2 py-1.5 text-xs text-amber-800" role="status">
            ⚠️ {describeSoftDailyLimitHits(plan.softLimitHits)} — 막지는 않습니다. 적용 전에 확인해 주세요.
          </p>
        )}
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={onClose} className="flex-1">취소</Button>
          <Button size="sm" onClick={handleApply} disabled={loading || historicalLoading || historicalLoadFailed || priceLoadFailed || applying || (plan.additions.length === 0 && plan.conversions.length === 0 && plan.removals.length === 0)} className="flex-1">
            {applying ? "적용 중..." : "제안 적용"}
          </Button>
        </div>
      </div>
    </div>
  );
}
