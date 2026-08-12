// src/features/calendar/components/PatternApplyPanel.tsx
"use client";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { calcWork, getDailyLimitHours, isDailyLimitHard } from "@/domain/schedule/workCalculation";
import { buildPatternBatchPlan, buildPatternDatePlan } from "@/domain/voucher/patternApply";
import {
  fetchCareCoachAnnualSchedulesForClients,
  fetchSchedulesForMonthValidation,
  saveSchedulesBatch,
} from "@/services/schedule.service";
import toast from "react-hot-toast";
import { describeOperationError } from "@/utils/operationError";
import type { AppUser, Pattern, Schedule, Client } from "@/types";

interface PatternInfo {
  pattern: Pattern;
  okDates: string[];
  conflictDates: string[];
}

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
  onClose: () => void;
  selectedClientIds?: string[];
}

const DAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"];

export function PatternApplyPanel({ patterns, holidaySet, year, month, existingSchedules, clients, userUid, user, validationScope, onClose, selectedClientIds }: Props) {
  const [validationSchedules, setValidationSchedules] = useState<Schedule[]>(existingSchedules);
  const [validationLoading, setValidationLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setValidationLoading(true);
    // 충돌 검사는 대상 월만 필요하다 — 연간 한도는 적용 시점에 대상자별로 따로 읽는다.
    fetchSchedulesForMonthValidation(year, month, user, validationScope)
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
  }, [year, month, user, validationScope]);

  const filteredPatterns = useMemo(() => {
    if (!selectedClientIds || selectedClientIds.length === 0) return patterns;
    return patterns.filter((p) => selectedClientIds.includes(p.clientId));
  }, [patterns, selectedClientIds]);

  const [checked, setChecked] = useState<Set<string>>(() => new Set(patterns.map((p) => p.id)));

  const patternInfos = useMemo<PatternInfo[]>(() => {
    const selectedPlans = buildPatternBatchPlan({
      patterns: filteredPatterns.filter((pattern) => checked.has(pattern.id)),
      year,
      month,
      holidaySet,
      existingSchedules: validationSchedules,
    });
    const selectedById = new Map(selectedPlans.map((plan) => [plan.pattern.id, plan]));

    return filteredPatterns.map((pattern) => {
      const selectedPlan = selectedById.get(pattern.id);
      if (selectedPlan) return selectedPlan;

      const { okDates, conflictDates } = buildPatternDatePlan({
        pattern,
        year,
        month,
        holidaySet,
        existingSchedules: validationSchedules,
      });
      return { pattern, okDates, conflictDates };
    });
  }, [filteredPatterns, checked, holidaySet, year, month, validationSchedules]);

  const toggleCheck = (id: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });

  const totalOk = patternInfos.filter((pi) => checked.has(pi.pattern.id)).reduce((sum, pi) => sum + pi.okDates.length, 0);
  const totalConflict = patternInfos.filter((pi) => checked.has(pi.pattern.id)).reduce((sum, pi) => sum + pi.conflictDates.length, 0);

  const [applying, setApplying] = useState(false);

  const handleApply = async () => {
    if (totalOk === 0) { toast.error("생성할 수 있는 근무가 없습니다."); return; }
    setApplying(true);
    try {
      const now = new Date().toISOString();
      const plannedSchedules = [...validationSchedules];
      const scheduleItems: Array<Omit<Schedule, "id">> = [];

      // 돌봄코치 연간 한도는 월 데이터로는 판정할 수 없어 관여 대상자만 따로 읽는다.
      // (돌봄코치 패턴이 없으면 조회가 아예 나가지 않는다.)
      const careCoachClientIds = patternInfos
        .filter(({ pattern, okDates }) => checked.has(pattern.id) && pattern.service === "돌봄코치" && okDates.length > 0)
        .map(({ pattern }) => pattern.clientId);
      const annualPool = await fetchCareCoachAnnualSchedulesForClients(year, careCoachClientIds);

      for (const { pattern, okDates } of patternInfos) {
        if (!checked.has(pattern.id)) continue;

        for (const date of okDates) {
          const calc = calcWork(
            {
              date,
              startTime: pattern.startTime,
              endTime: pattern.endTime,
              service: pattern.service,
              isOvernightEnd: pattern.isOvernightEnd ?? false,
            },
            holidaySet,
          );
          const limitH = getDailyLimitHours(pattern.service);
          if (limitH !== undefined && isDailyLimitHard(pattern.service)) {
            const todayHours = plannedSchedules
              .filter((schedule) =>
                schedule.date === date &&
                schedule.workerId === pattern.workerId &&
                schedule.service === pattern.service
              )
              .reduce((sum, schedule) => sum + (schedule.hours ?? 0), 0);
            if (todayHours + calc.effectiveHours > limitH) {
              throw new Error(`${date} 시니어 일일 ${limitH}시간 한도를 초과합니다.`);
            }
          }
          if (pattern.service === "돌봄코치") {
            const client = clients.find((entry) => entry.id === pattern.clientId);
            const annualLimit = client?.돌봄코치AnnualLimit ?? 240;
            const usedHours = annualPool
              .filter((schedule) =>
                schedule.clientId === pattern.clientId &&
                schedule.date.startsWith(`${year}-`)
              )
              .reduce((sum, schedule) => sum + (schedule.hours ?? 0), 0);
            if (usedHours + calc.effectiveHours > annualLimit) {
              throw new Error(`${pattern.clientName} 돌봄코치 연간 ${annualLimit}시간 한도를 초과합니다.`);
            }
          }

          const scheduleData = {
            date,
            clientId: pattern.clientId,
            clientName: pattern.clientName,
            service: pattern.service,
            workerId: pattern.workerId,
            workerName: pattern.workerName,
            startTime: pattern.startTime,
            endTime: pattern.endTime,
            hours: calc.effectiveHours,
            ...(calc.bonusHours > 0 && { bonusHours: calc.bonusHours }),
            ...(pattern.isOvernightEnd && { isOvernightEnd: true }),
            note: pattern.note,
            createdBy: userUid,
            updatedBy: userUid,
            createdAt: now,
            updatedAt: now,
          };
          scheduleItems.push(scheduleData);
          const planned = { id: `planned-${pattern.id}-${date}`, ...scheduleData };
          plannedSchedules.push(planned);
          // 같은 배치 안의 돌봄코치 근무도 연간 누계에 반영해야 한다(한 번에 여러 건 생성).
          if (pattern.service === "돌봄코치") annualPool.push(planned);
        }
      }

      await saveSchedulesBatch(scheduleItems);
      toast.success(`${totalOk}건의 근무가 생성됐습니다.${totalConflict > 0 ? ` (충돌 ${totalConflict}건 건너뜀)` : ""}`);
      onClose();
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : '알 수 없는 오류';
      toast.error(`적용 중 오류가 발생했습니다: ${errorMessage}`);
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
        {patternInfos.length === 0 && (
          <p className="text-xs text-gray-400 text-center py-8">활성 패턴이 없습니다.</p>
        )}
        {patternInfos.map(({ pattern, okDates, conflictDates }) => (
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
              <div className="flex gap-2 mt-1.5 text-xs">
                {okDates.length > 0 && (
                  <span className="text-green-600">생성 {okDates.length}건</span>
                )}
                {conflictDates.length > 0 && (
                  <span className="text-red-500">충돌 {conflictDates.length}건 건너뜀</span>
                )}
                {okDates.length === 0 && conflictDates.length === 0 && (
                  <span className="text-gray-400">해당 날짜 없음</span>
                )}
              </div>
            </div>
          </label>
        ))}
      </div>

      <div className="border-t px-4 py-3 space-y-2">
        <div className="text-xs text-gray-600 flex justify-between">
          <span>생성 예정: <strong className="text-green-600">{totalOk}건</strong></span>
          {totalConflict > 0 && <span>충돌 건너뜀: <strong className="text-red-500">{totalConflict}건</strong></span>}
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={onClose} className="flex-1">취소</Button>
          <Button size="sm" onClick={handleApply} disabled={validationLoading || applying || totalOk === 0} className="flex-1">
            {validationLoading ? "검증 중..." : applying ? "적용 중..." : "적용"}
          </Button>
        </div>
      </div>
    </div>
  );
}
