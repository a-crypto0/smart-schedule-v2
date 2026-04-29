// src/components/calendar/PatternApplyPanel.tsx
"use client";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { writeBatch, doc, collection } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import { checkWorkerOverlap, checkClientOverlap } from "@/utils/overlap";
import { calcWork } from "@/utils/workCalculation";
import toast from "react-hot-toast";
import type { Pattern, Schedule, Client } from "@/types";

function getDatesForDayOfWeek(
  year: number,
  month: number,
  dayOfWeek: number,
  skipHolidays: boolean,
  holidaySet: Set<string>
): string[] {
  const dates: string[] = [];
  const d = new Date(year, month - 1, 1);
  while (d.getMonth() === month - 1) {
    if (d.getDay() === dayOfWeek) {
      const dateStr = `${year}-${String(month).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      if (!skipHolidays || !holidaySet.has(dateStr)) {
        dates.push(dateStr);
      }
    }
    d.setDate(d.getDate() + 1);
  }
  return dates;
}

function calcHours(startTime: string, endTime: string): number {
  const [sh, sm] = startTime.split(":").map(Number);
  const [eh, em] = endTime.split(":").map(Number);
  return Math.max(0, (eh * 60 + em - (sh * 60 + sm)) / 60);
}

function getWeekdayDatesInMonth(year: number, month: number): string[] {
  const dates: string[] = [];
  const daysInMonth = new Date(year, month, 0).getDate();
  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const d = new Date(dateStr + "T00:00:00Z");
    const dow = d.getUTCDay();
    if (dow >= 1 && dow <= 5) { // 월~금
      dates.push(dateStr);
    }
  }
  return dates;
}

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
  onClose: () => void;
  selectedClientIds?: string[];
}

const DAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"];

export function PatternApplyPanel({ patterns, holidaySet, year, month, existingSchedules, clients, userUid, onClose, selectedClientIds }: Props) {
  const filteredPatterns = useMemo(() => {
    if (!selectedClientIds || selectedClientIds.length === 0) return patterns;
    return patterns.filter((p) => selectedClientIds.includes(p.clientId));
  }, [patterns, selectedClientIds]);

  const patternInfos = useMemo<PatternInfo[]>(() => {
    return filteredPatterns.map((p) => {
      const days = Array.isArray(p.dayOfWeek) ? p.dayOfWeek : [p.dayOfWeek];
      const dates = days
        .flatMap((dow) => getDatesForDayOfWeek(year, month, dow, p.skipHolidays, holidaySet))
        .sort();
      const okDates: string[] = [];
      const conflictDates: string[] = [];

      for (const date of dates) {
        const daySlots = existingSchedules
          .filter((s) => s.date === date)
          .map((s) => ({ startTime: s.startTime, endTime: s.endTime, workerId: s.workerId, clientId: s.clientId, id: s.id }));
        const slot = { startTime: p.startTime, endTime: p.endTime, workerId: p.workerId, clientId: p.clientId };
        const workerConflict = checkWorkerOverlap(slot, daySlots);
        const clientConflict = checkClientOverlap(slot, daySlots);
        if (workerConflict.hasOverlap || clientConflict.hasOverlap) {
          conflictDates.push(date);
        } else {
          okDates.push(date);
        }
      }
      return { pattern: p, okDates, conflictDates };
    });
  }, [filteredPatterns, holidaySet, year, month, existingSchedules]);

  const [checked, setChecked] = useState<Set<string>>(() => new Set(patterns.map((p) => p.id)));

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
      const batch = writeBatch(db);
      const now = new Date().toISOString();

      for (const { pattern, okDates } of patternInfos) {
        if (!checked.has(pattern.id)) continue;

        // 시니어 서비스: 특수 처리 (월-금 + 공휴일 자동)
        if (pattern.service === "시니어") {
          const client = clients.find(c => c.id === pattern.clientId);
          const seniorLimit = client?.시니어SessionLimit ?? 20;

          // 1. 월-금 날짜 (공휴일 제외)
          const weekdayDates = getWeekdayDatesInMonth(year, month).filter(d => !holidaySet.has(d));

          // 2. 공휴일도 자동 추가 (이번 달 월~금만)
          const publicHolidayDates: string[] = [];
          const monthPrefix = `${year}-${String(month).padStart(2, "0")}-`;
          for (const holiday of holidaySet.values()) {
            if (!holiday.startsWith(monthPrefix)) continue; // 이번 달이 아니면 스킵
            const d = new Date(holiday + "T00:00:00Z");
            const dow = d.getUTCDay();
            if (dow >= 1 && dow <= 5) { // 월~금
              publicHolidayDates.push(holiday);
            }
          }

          // 3. 총 회차 (월-금 + 공휴일, 20회 리밋)
          const allDates = [...weekdayDates, ...publicHolidayDates].sort().slice(0, seniorLimit);

          // 4. Schedule 추가
          for (const date of allDates) {
            // 중복 체크: 이미 같은 날짜에 같은 워커의 근무가 있으면 스킵
            const alreadyExists = existingSchedules.some(
              s => s.date === date && s.workerId === pattern.workerId && s.clientId === pattern.clientId
            );
            if (alreadyExists) continue;

            const ref = doc(collection(db, COLLECTIONS.SCHEDULES));
            const isPublicHoliday = publicHolidayDates.includes(date);

            batch.set(ref, {
              date,
              clientId: pattern.clientId,
              clientName: pattern.clientName,
              service: pattern.service,
              workerId: pattern.workerId,
              workerName: pattern.workerName,
              startTime: pattern.startTime,
              endTime: pattern.endTime,
              hours: isPublicHoliday ? 0 : calcHours(pattern.startTime, pattern.endTime),
              ...(isPublicHoliday && { isPublicHolidaySession: true }),
              note: isPublicHoliday ? "(공휴일 자동)" : pattern.note,
              createdBy: userUid,
              updatedBy: userUid,
              createdAt: now,
              updatedAt: now,
            });
          }
        } else {
          for (const date of okDates) {
            const ref = doc(collection(db, COLLECTIONS.SCHEDULES));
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

            batch.set(ref, {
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
            });
          }
        }
      }

      await batch.commit();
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
          <Button size="sm" onClick={handleApply} disabled={applying || totalOk === 0} className="flex-1">
            {applying ? "적용 중..." : "적용"}
          </Button>
        </div>
      </div>
    </div>
  );
}
