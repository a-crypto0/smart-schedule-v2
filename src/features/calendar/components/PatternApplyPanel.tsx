// src/features/calendar/components/PatternApplyPanel.tsx
// 패턴 적용 패널 — 되는 날짜까지만 적용한다(배정 소진·한도 초과는 그 날짜만 건너뜀).
"use client";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { buildPatternDatePlan } from "@/domain/voucher/patternApply";
import { buildPatternBudgetPlan, type PatternBudgetDatePlan } from "@/domain/voucher/patternBudgetPlan";
import { describeSoftDailyLimitHits } from "@/domain/schedule/dailyLimitWarning";
import { saveSchedulesBatch } from "@/services/schedule.service";
import { chunkedSaveNotice, partialSaveMessage } from "@/features/calendar/components/helpers/chunkedSave";
import { fetchCareCoachAnnualSchedulesForClients, fetchSchedulesForMonthValidation } from "@/services/schedule-queries.service";
import { fetchUnitPricesByYear } from "@/services/unit-price.service";
import toast from "react-hot-toast";
import { describeOperationError } from "@/utils/operationError";
import type { AppUser, Holiday, Pattern, Schedule, Client, UnitPrice } from "@/types";

interface Props {
  patterns: Pattern[];
  holidaySet: Set<string>;
  year: number;
  month: number;
  existingSchedules: Schedule[];
  clients: Client[];
  userUid: string;
  // 연간 한도 검증 조회를 rules 읽기 범위로 좁히기 위한 사용자·대상자 스코프.
  user: AppUser | null;
  validationScope: string[] | null;
  // 배정(월 한도) 계산에 필요한 것 — 이월은 연초~전월 근무에서, 명절 추가는 공휴일 이름에서 나온다.
  historicalSchedules: Schedule[];
  /** 이월 이력 조회 실패 — 배정이 실제보다 크게 잡히므로 "되는 날까지" 판정을 믿을 수 없다. */
  historicalLoadFailed: boolean;
  /**
   * 이월 이력을 아직 받는 중 — 서버가 다시 집계하는 동안(A3-004)은 수십 초일 수 있다. 그동안은 이력이 비어
   * 배정이 부풀어 있으므로 적용을 막는다(바우처 채우기·자동 생성 패널과 같다).
   */
  historicalLoading?: boolean;
  holidays: Holiday[];
  onClose: () => void;
  selectedClientIds?: string[];
}

const DAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"];

/** 배정 부족·한도 초과를 합쳐 "건너뜀"으로 보여준다 — 사용자에게는 둘 다 "안 들어간 날"이다. */
function skippedCount(plan: PatternBudgetDatePlan): number {
  return plan.budgetSkippedDates.length + plan.limitSkippedDates.length;
}

export function PatternApplyPanel({
  patterns, holidaySet, year, month, existingSchedules, clients, userUid, user, validationScope,
  historicalSchedules, historicalLoadFailed, historicalLoading = false, holidays, onClose, selectedClientIds,
}: Props) {
  const [validationSchedules, setValidationSchedules] = useState<Schedule[]>(existingSchedules);
  const [validationLoading, setValidationLoading] = useState(true);
  const [unitPrices, setUnitPrices] = useState<UnitPrice[]>([]);
  // 돌봄코치 연간 한도는 월 데이터로 판정할 수 없어 관여 대상자의 그 해 근무를 따로 읽는다.
  const [annualPool, setAnnualPool] = useState<Schedule[]>([]);
  // 150건 넘는 적용이 중간 청크에서 실패하면 앞 청크는 이미 저장돼 있다(A5-002). 그때 이 값을 올려
  // 검증 조회(와 돌봄코치 연간 누계)를 다시 돌린다 — 저장된 근무가 기존 근무로 잡혀 다음 계획에서 겹침으로
  // 빠지고 배정 잔여도 줄어든다. 읽기: 패널을 다시 연 것과 같은 1회(부분 실패 때만).
  const [reloadKey, setReloadKey] = useState(0);

  const clientCount = clients.length;

  // 이 패널이 적용할 수 있는 패턴 — 달력에서 고른 대상자의 것만(고르지 않았으면 전부).
  const filteredPatterns = useMemo(() => {
    if (!selectedClientIds || selectedClientIds.length === 0) return patterns;
    return patterns.filter((p) => selectedClientIds.includes(p.clientId));
  }, [patterns, selectedClientIds]);

  // 이 패널이 만들 수 있는 근무의 대상자·근무자 전부. 무스코프 사용자(admin·coach)의
  // 충돌 검사 조회를 이 두 축으로 좁힌다 — 겹침·일일 한도는 그 안에서만 성립하므로
  // 판정은 같고, 월 전체(≈6,000건) 대신 관여분만 읽는다. 체크박스와 무관하게 후보
  // 전체를 넣어 체크를 바꿔도 다시 읽지 않는다.
  // ⚠️ 축은 **적용할 수 있는 패턴**(`filteredPatterns`)에서 만든다. 예전에는 센터 전체 활성 패턴에서
  // 만들어 대상자 몇 명만 골라도 두 축이 센터를 덮었다(월을 두 번 — ≈12,000건).
  const patternAxesKey = useMemo(
    () => [
      [...new Set(filteredPatterns.map((pattern) => pattern.clientId))].sort().join(","),
      [...new Set(filteredPatterns.map((pattern) => pattern.workerId))].sort().join(","),
    ].join("|"),
    [filteredPatterns],
  );

  useEffect(() => {
    let active = true;
    setValidationLoading(true);
    const [clientKey, workerKey] = patternAxesKey.split("|");
    // 충돌 검사는 대상 월만 필요하다 — 연간 한도는 아래에서 대상자별로 따로 읽는다.
    fetchSchedulesForMonthValidation(year, month, user, validationScope, {
      clientIds: clientKey.split(",").filter(Boolean),
      workerIds: workerKey.split(",").filter(Boolean),
      // 축이 센터 대부분을 덮으면 월 1회 조회로 바꾼다(두 축 중복 과금 방지).
      totalClients: clientCount,
    })
      .then((items) => {
        if (active) setValidationSchedules(items);
      })
      .catch((error) => {
        const detail = describeOperationError("fetchSchedulesForMonthValidation", error);
        if (active) toast.error(`패턴 충돌 검사용 근무 데이터를 불러오지 못했습니다.${detail}`);
      })
      .finally(() => {
        if (active) setValidationLoading(false);
      });
    return () => { active = false; };
  }, [year, month, user, validationScope, patternAxesKey, clientCount, reloadKey]);

  // 장기요양 배정은 금액이라 단가표가 필요하다(바우처 제안 패널과 같은 조회).
  useEffect(() => {
    let active = true;
    fetchUnitPricesByYear(year)
      .then((items) => { if (active) setUnitPrices(items); })
      .catch((error) => {
        const detail = describeOperationError("fetchUnitPricesByYear", error);
        if (active) toast.error(`요양급여 단가를 불러오지 못했습니다. 금액 배정 검사는 건너뜁니다.${detail}`);
      });
    return () => { active = false; };
  }, [year]);

  const [checked, setChecked] = useState<Set<string>>(() => new Set(patterns.map((p) => p.id)));

  const careCoachClientIds = useMemo(
    () => [...new Set(
      filteredPatterns
        .filter((pattern) => checked.has(pattern.id) && pattern.service === "돌봄코치")
        .map((pattern) => pattern.clientId),
    )],
    [filteredPatterns, checked],
  );
  const careCoachKey = careCoachClientIds.join(",");

  useEffect(() => {
    let active = true;
    if (careCoachKey === "") { setAnnualPool([]); return; }
    fetchCareCoachAnnualSchedulesForClients(year, careCoachKey.split(","))
      .then((items) => { if (active) setAnnualPool(items); })
      .catch((error) => {
        const detail = describeOperationError("fetchCareCoachAnnualSchedulesForClients", error);
        if (active) toast.error(`돌봄코치 연간 한도 검사용 근무를 불러오지 못했습니다.${detail}`);
      });
    return () => { active = false; };
  }, [year, careCoachKey, reloadKey]);

  const monthHolidayNames = useMemo(() => {
    const prefix = `${year}-${String(month).padStart(2, "0")}`;
    return holidays.filter((holiday) => holiday.date.startsWith(prefix)).map((holiday) => holiday.name);
  }, [holidays, year, month]);

  // 체크한 패턴은 배정·한도까지 반영한 계획으로, 체크 안 한 패턴은 겹침만 본 미리보기로.
  const budgetPlan = useMemo(
    () => buildPatternBudgetPlan({
      patterns: filteredPatterns.filter((pattern) => checked.has(pattern.id)),
      year,
      month,
      holidaySet,
      existingSchedules: validationSchedules,
      clients,
      historySchedules: historicalSchedules,
      monthHolidayNames,
      unitPrices,
      careCoachAnnualSchedules: annualPool,
    }),
    [filteredPatterns, checked, year, month, holidaySet, validationSchedules, clients,
      historicalSchedules, monthHolidayNames, unitPrices, annualPool],
  );

  const patternInfos = useMemo<PatternBudgetDatePlan[]>(() => {
    const selectedById = new Map(budgetPlan.perPattern.map((plan) => [plan.pattern.id, plan]));

    return filteredPatterns.map((pattern) => {
      const selectedPlan = selectedById.get(pattern.id);
      if (selectedPlan) return selectedPlan;

      // 체크가 풀린 패턴은 "체크하면 몇 건이 될지"만 보여주면 되므로 겹침만 계산한다.
      const { okDates, conflictDates } = buildPatternDatePlan({
        pattern, year, month, holidaySet, existingSchedules: validationSchedules,
      });
      return { pattern, okDates, conflictDates, budgetSkippedDates: [], limitSkippedDates: [] };
    });
  }, [filteredPatterns, budgetPlan, holidaySet, year, month, validationSchedules]);

  const toggleCheck = (id: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });

  const totalOk = budgetPlan.shifts.length;
  const totalConflict = budgetPlan.perPattern.reduce((sum, plan) => sum + plan.conflictDates.length, 0);
  const totalSkipped = budgetPlan.perPattern.reduce((sum, plan) => sum + skippedCount(plan), 0);
  // 소프트 한도(활동지원 12h·방문형 8h)는 건너뛰지 않고 적용된다 — 몇 건인지만 알린다.
  const softLimitText = describeSoftDailyLimitHits(budgetPlan.softLimitHits);

  const [applying, setApplying] = useState(false);
  const chunkNotice = chunkedSaveNotice(totalOk);

  const handleApply = async () => {
    if (totalOk === 0) { toast.error("생성할 수 있는 근무가 없습니다."); return; }
    setApplying(true);
    let saved = 0;
    try {
      const now = new Date().toISOString();
      // 계획은 이미 날짜 순이다 — 저장 메타만 채워 그대로 보낸다.
      const scheduleItems = budgetPlan.shifts.map(({ pattern, date, hours, bonusHours }) => ({
        date,
        clientId: pattern.clientId,
        clientName: pattern.clientName,
        service: pattern.service,
        workerId: pattern.workerId,
        workerName: pattern.workerName,
        startTime: pattern.startTime,
        endTime: pattern.endTime,
        hours,
        ...(bonusHours > 0 && { bonusHours }),
        ...(pattern.isOvernightEnd && { isOvernightEnd: true }),
        note: pattern.note,
        createdBy: userUid,
        updatedBy: userUid,
        createdAt: now,
        updatedAt: now,
      }));

      await saveSchedulesBatch(scheduleItems, (done) => { saved = done; });
      const skipped = [
        totalConflict > 0 ? `충돌 ${totalConflict}건` : "",
        totalSkipped > 0 ? `배정·한도 부족 ${totalSkipped}건` : "",
      ].filter(Boolean).join(", ");
      toast.success(`${totalOk}건의 근무가 생성됐습니다.${skipped ? ` (${skipped} 건너뜀)` : ""}`);
      onClose();
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : '알 수 없는 오류';
      if (saved > 0) {
        toast.error(partialSaveMessage(saved, totalOk, errorMessage), { duration: 10_000 });
        setReloadKey((key) => key + 1);
      } else {
        toast.error(`적용 중 오류가 발생했습니다: ${errorMessage}`);
      }
      console.error('패턴 적용 오류:', error);
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="fixed inset-y-0 right-0 w-80 bg-white shadow-2xl border-l z-40 flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b">
        <h3 className="text-sm font-semibold text-gray-800">패턴 적용 — {year}년 {month}월</h3>
        <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-lg leading-none">×</button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {/* 이월을 못 읽으면 배정이 실제보다 커져 "되는 날까지"가 너무 많이 통과한다. */}
        {historicalLoadFailed && (
          <p className="rounded-lg bg-red-50 px-3 py-2.5 text-xs text-red-700" role="alert">
            지난 근무를 불러오지 못해 <b>이월이 빠진 배정</b>으로 계산합니다. 배정이 실제보다
            크게 잡혀 월말까지 다 통과할 수 있으니, 적용 전에 새로 고쳐 주세요.
          </p>
        )}
        {softLimitText && (
          <p className="rounded-lg bg-amber-50 px-3 py-2.5 text-xs text-amber-800" role="status">
            ⚠️ {softLimitText}. 막지는 않지만 적용 전에 확인해 주세요.
          </p>
        )}
        {patternInfos.length === 0 && (
          <p className="text-xs text-gray-400 text-center py-8">활성 패턴이 없습니다.</p>
        )}
        {patternInfos.map((plan) => {
          const { pattern, okDates, conflictDates } = plan;
          const skipped = skippedCount(plan);
          return (
            <label
              key={pattern.id}
              className={`flex gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                checked.has(pattern.id) ? "border-blue-300 bg-blue-50" : "border-gray-200 bg-gray-50"
              }`}
            >
              <input
                type="checkbox"
                checked={checked.has(pattern.id)}
                onChange={() => toggleCheck(pattern.id)}
                className="mt-0.5 accent-blue-600 shrink-0"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 mb-1">
                  <div className="flex gap-0.5 shrink-0">
                    {(Array.isArray(pattern.dayOfWeek) ? pattern.dayOfWeek : [pattern.dayOfWeek]).map((d) => (
                      <span key={d} className="w-5 h-5 flex items-center justify-center text-xs font-bold rounded-full bg-blue-100 text-blue-700">
                        {DAY_LABELS[d]}
                      </span>
                    ))}
                  </div>
                  <span className="text-xs font-medium text-gray-800 truncate">
                    {pattern.clientName} · {pattern.service}
                  </span>
                </div>
                <p className="text-xs text-gray-500">{pattern.workerName} · {pattern.startTime}~{pattern.endTime}</p>
                <div className="flex flex-wrap gap-2 mt-1.5 text-xs">
                  {okDates.length > 0 && (
                    <span className="text-green-600">생성 {okDates.length}건</span>
                  )}
                  {conflictDates.length > 0 && (
                    <span className="text-red-500">충돌 {conflictDates.length}건 건너뜀</span>
                  )}
                  {skipped > 0 && (
                    <span className="text-amber-600">배정 부족 {skipped}건 건너뜀</span>
                  )}
                  {okDates.length === 0 && conflictDates.length === 0 && skipped === 0 && (
                    <span className="text-gray-400">해당 날짜 없음</span>
                  )}
                </div>
                {skipped > 0 && (
                  <p className="mt-1 text-xs text-gray-500">
                    남은 배정으로 들어가는 날짜까지만 적용합니다 ({plan.budgetSkippedDates[0] ?? plan.limitSkippedDates[0]} 이후 일부).
                  </p>
                )}
              </div>
            </label>
          );
        })}

        {/* 적용 후 예상 잔여 — 배정을 실제로 쓴 바우처만 */}
        {budgetPlan.budgets.length > 0 && (
          <div className="rounded-lg border border-gray-200 bg-white p-3">
            <p className="text-xs font-medium text-gray-700">적용 후 배정 잔여 (예상)</p>
            <ul className="mt-1 space-y-0.5">
              {budgetPlan.budgets.map((budget) => (
                <li key={`${budget.clientId}-${budget.kind}`} className="flex justify-between text-xs text-gray-600">
                  <span className="truncate">{budget.clientName} · {budget.label}</span>
                  <span className="shrink-0 tabular-nums">
                    {formatBudget(budget.remainingBefore, budget.unit)} → <b className={budget.remainingAfter < 0 ? "text-red-500" : "text-gray-800"}>{formatBudget(budget.remainingAfter, budget.unit)}</b>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-1.5 text-xs text-gray-400">
              가산은 저장 시 하루 4시간 한도로 다시 배분되므로 실제 값과 조금 다를 수 있습니다.
            </p>
          </div>
        )}
      </div>

      <div className="border-t px-4 py-3 space-y-2">
        <div className="text-xs text-gray-600 flex flex-wrap justify-between gap-x-2">
          <span>생성 예정: <strong className="text-green-600">{totalOk}건</strong></span>
          {totalConflict > 0 && <span>충돌: <strong className="text-red-500">{totalConflict}건</strong></span>}
          {totalSkipped > 0 && <span>배정 부족: <strong className="text-amber-600">{totalSkipped}건</strong></span>}
        </div>
        {chunkNotice && <p className="text-xs text-gray-500" role="status">{chunkNotice}</p>}
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={onClose} className="flex-1">취소</Button>
          <Button size="sm" onClick={handleApply} disabled={validationLoading || historicalLoading || applying || totalOk === 0} className="flex-1">
            {validationLoading ? "검증 중..." : historicalLoading ? "지난 사용량 불러오는 중..." : applying ? "적용 중..." : "적용"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function formatBudget(value: number, unit: "hours" | "won"): string {
  if (unit === "won") return `${value.toLocaleString()}원`;
  return `${value % 1 === 0 ? value : value.toFixed(1)}h`;
}
