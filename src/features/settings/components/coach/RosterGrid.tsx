// src/features/settings/components/coach/RosterGrid.tsx
// 주거코치 근무표 그리드 — 엑셀 근무표와 같은 "행=코치, 열=날짜" 표와 행 끝 집계(근무·주휴·연차).
// HouseCoachRosterPanel에서 분리(동작 불변, B1 3-E). 그리기만 하고, 칸을 누르면 받은 onCellClick으로 알린다(관리자만 눌린다).
"use client";
import type { MouseEvent } from "react";
import { WEEKDAY_LABELS } from "@/constants";
import { round1 } from "@/domain/shared/rounding";
import type { HouseCoachShift, Worker } from "@/types";
import { rosterCellKey, type RosterDay } from "./useHouseCoachRoster";

/** 칸 안 한 기록의 글자와 색. 공휴일에 시작하는 근무는 '공'을 붙여 휴일근로로 보인다. */
function cellLabel(shift: HouseCoachShift, holidaySet: Set<string>): { text: string; className: string } {
  const dayType = shift.dayType ?? "work";
  if (dayType === "weeklyRest") return { text: "주휴", className: "bg-sky-100 text-sky-700" };
  if (dayType === "annualLeave") return { text: "연차", className: "bg-emerald-100 text-emerald-700" };
  if (dayType === "education") {
    const hours = typeof shift.educationMinutes === "number" ? round1(shift.educationMinutes / 60) : 0;
    return { text: `교육 ${hours}h`, className: "bg-amber-100 text-amber-800" };
  }
  const holidayPrefix = holidaySet.has(shift.date) ? "공" : "";
  return {
    text: `${holidayPrefix}${shift.shiftCode ?? shift.startTime}`,
    className: holidayPrefix ? "bg-red-100 text-red-700" : "bg-purple-100 text-purple-700",
  };
}

/** 코치 한 명의 그 달 근무·주휴·연차 일수(교육은 세지 않는다). */
function rowStats(shifts: HouseCoachShift[], coachId: string) {
  let workDays = 0;
  let weeklyRest = 0;
  let annualLeave = 0;
  for (const shift of shifts) {
    if (shift.coachId !== coachId) continue;
    const dayType = shift.dayType ?? "work";
    if (dayType === "work") workDays += 1;
    else if (dayType === "weeklyRest") weeklyRest += 1;
    else if (dayType === "annualLeave") annualLeave += 1;
  }
  return { workDays, weeklyRest, annualLeave };
}

export function RosterGrid({
  coaches,
  days,
  shifts,
  shiftsByCell,
  holidaySet,
  isAdmin,
  onCellClick,
}: {
  coaches: Worker[];
  days: RosterDay[];
  shifts: HouseCoachShift[];
  shiftsByCell: Map<string, HouseCoachShift[]>;
  holidaySet: Set<string>;
  isAdmin: boolean;
  onCellClick: (event: MouseEvent, coach: Worker, date: string) => void;
}) {
  return (
    <div className="border border-border rounded-xl overflow-x-auto">
      <table className="text-xs border-collapse min-w-full">
        <thead>
          <tr className="bg-muted/60 text-muted-foreground">
            <th className="sticky left-0 z-10 bg-muted px-3 py-2 text-left font-medium border-b border-border min-w-[72px]">코치</th>
            {days.map(({ day, date, weekday }) => (
              <th
                key={date}
                className={`px-1 py-1 text-center font-medium border-b border-l border-border min-w-[46px] ${
                  holidaySet.has(date) || weekday === 0 ? "text-red-600" : weekday === 6 ? "text-blue-600" : ""
                }`}
              >
                <div>{day}</div>
                <div className="font-normal">{WEEKDAY_LABELS[weekday]}</div>
              </th>
            ))}
            <th className="px-2 py-1 text-center font-medium border-b border-l border-border min-w-[88px]">집계</th>
          </tr>
        </thead>
        <tbody>
          {coaches.length === 0 ? (
            <tr>
              <td colSpan={days.length + 2} className="p-6 text-center text-sm text-muted-foreground">
                활성 주거코치 계정이 없습니다.
              </td>
            </tr>
          ) : coaches.map((coach) => {
            const stats = rowStats(shifts, coach.id);
            return (
              <tr key={coach.id} className="bg-card">
                <td className="sticky left-0 z-10 bg-card px-3 py-1.5 font-medium text-foreground border-b border-border whitespace-nowrap">
                  {coach.name}
                </td>
                {days.map(({ date }) => {
                  const cellShifts = shiftsByCell.get(rosterCellKey(coach.id, date)) ?? [];
                  return (
                    <td key={date} className="p-0 border-b border-l border-border align-top">
                      <button
                        type="button"
                        onClick={(e) => onCellClick(e, coach, date)}
                        disabled={!isAdmin}
                        className={`w-full min-h-[44px] px-0.5 py-1 flex flex-col items-stretch gap-0.5 transition-colors ${isAdmin ? "hover:bg-muted/50" : "cursor-default"}`}
                        aria-label={`${coach.name} ${date}`}
                      >
                        {cellShifts.map((shift) => {
                          const { text, className } = cellLabel(shift, holidaySet);
                          return (
                            <span key={shift.id} className={`rounded px-1 py-0.5 text-center leading-tight font-medium truncate ${className}`}>
                              {text}
                            </span>
                          );
                        })}
                      </button>
                    </td>
                  );
                })}
                <td className="px-2 py-1.5 text-center text-muted-foreground border-b border-l border-border whitespace-nowrap">
                  근무 {stats.workDays} · 주휴 {stats.weeklyRest} · 연차 {stats.annualLeave}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
