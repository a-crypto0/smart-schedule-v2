"use client";
// 주거코치 월간 근무표 — 엑셀 근무표와 같은 "행=코치, 열=날짜" 그리드.
// 셀 클릭 → 근무 코드/주휴/연차를 즉시 지정하고, 교육·회의·상세 편집은 모달로 연다.
// 근무 코드 프리셋과 코치별 급여 파라미터(1일 소정근로·주휴 대상)도 여기서 관리한다(admin).
import { useEffect, useMemo, useRef, useState } from "react";
import { format, parseISO } from "date-fns";
import { Button } from "@/components/ui/Button";
import { SettingsPanelHeader } from "@/features/settings/components/SettingsPanelHeader";
import { HouseCoachModal } from "@/features/coach/HouseCoachModal";
import { HouseCoachRosterImportPanel } from "@/features/settings/components/HouseCoachRosterImportPanel";
import { CoachAutoRosterPanel } from "@/features/settings/components/CoachAutoRosterPanel";
import { ConfigEditor } from "./coach/ConfigEditor";
import { generateHouseCoachRosterTemplate } from "@/domain/shared/csv/houseCoachRoster";
import {
  deleteHouseCoachShift,
  saveHouseCoachShiftsBatch,
  subscribeHouseCoachConfig,
  subscribeHouseCoachShiftsByMonth,
} from "@/services/house-coach.service";
import { subscribeWorkers } from "@/services/settings.service";
import { buildHolidaySet, subscribeHolidaysByYear } from "@/services/holiday.service";
import { useAuth } from "@/lib/auth-context";
import { hasRole } from "@/domain/access/roles";
import { scheduleErrorMessage } from "@/domain/schedule/scheduleErrorMessage";
import { HOUSE_COACH_DAY_TYPE_LABELS } from "@/constants";
import type {
  CoachModalState, Holiday, HouseCoachConfig,
  HouseCoachShift, HouseCoachShiftPreset, Worker,
} from "@/types";
import toast from "react-hot-toast";

const WEEKDAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"];

// 신규 프리셋 행의 기본값 (엑셀 N10과 동일한 야간 격일 패턴)

interface CellMenuState {
  coach: Worker;
  date: string;
  x: number;
  y: number;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function HouseCoachRosterPanel() {
  const { user } = useAuth();
  const isAdmin = hasRole(user, "admin");
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [shifts, setShifts] = useState<HouseCoachShift[]>([]);
  const [coaches, setCoaches] = useState<Worker[]>([]);
  const [config, setConfig] = useState<HouseCoachConfig | null>(null);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [cellMenu, setCellMenu] = useState<CellMenuState | null>(null);
  const [modal, setModal] = useState<CoachModalState>({ isOpen: false, mode: "create", date: null, data: null });
  const [saving, setSaving] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showAutoRoster, setShowAutoRoster] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => subscribeHouseCoachShiftsByMonth(year, month, setShifts), [year, month]);
  useEffect(() => subscribeWorkers((all) => setCoaches(all.filter((w) => hasRole(w, "coach")))), []);
  useEffect(() => subscribeHouseCoachConfig(setConfig), []);
  useEffect(() => subscribeHolidaysByYear(year, setHolidays), [year]);

  useEffect(() => {
    if (!cellMenu) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setCellMenu(null);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [cellMenu]);

  const holidaySet = useMemo(() => buildHolidaySet(holidays), [holidays]);
  const presets = useMemo(() => config?.presets ?? [], [config]);
  const daysInMonth = new Date(year, month, 0).getDate();
  const days = useMemo(() => Array.from({ length: daysInMonth }, (_, i) => {
    const date = `${year}-${pad2(month)}-${pad2(i + 1)}`;
    return { day: i + 1, date, weekday: new Date(year, month - 1, i + 1).getDay() };
  }), [year, month, daysInMonth]);

  const shiftsByCell = useMemo(() => {
    const map = new Map<string, HouseCoachShift[]>();
    for (const shift of shifts) {
      const key = `${shift.coachId}|${shift.date}`;
      const list = map.get(key) ?? [];
      list.push(shift);
      map.set(key, list);
    }
    return map;
  }, [shifts]);

  function moveMonth(delta: number) {
    const value = new Date(year, month - 1 + delta, 1);
    setYear(value.getFullYear());
    setMonth(value.getMonth() + 1);
    setCellMenu(null);
  }

  function downloadTemplate() {
    const blob = new Blob([generateHouseCoachRosterTemplate(coaches, year, month)], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `house_coach_roster_${year}-${pad2(month)}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  async function quickAssign(coach: Worker, date: string, preset: HouseCoachShiftPreset) {
    if (!user || !isAdmin || saving) return;
    setSaving(true);
    try {
      await saveHouseCoachShiftsBatch([{
        coachId: coach.id,
        coachName: coach.name,
        date,
        startTime: preset.startTime,
        endTime: preset.endTime,
        isOvernightEnd: preset.isOvernightEnd,
        shiftCode: preset.code,
        ...(preset.breakMinutes > 0 && { breakMinutes: preset.breakMinutes }),
        ...(preset.nightBreakMinutes > 0 && { nightBreakMinutes: preset.nightBreakMinutes }),
        note: "",
        createdBy: user.uid,
        updatedBy: user.uid,
      }]);
    } catch (error) {
      toast.error(scheduleErrorMessage(error, "저장 중 오류가 발생했습니다."));
    } finally {
      setSaving(false);
      setCellMenu(null);
    }
  }

  async function quickMarker(coach: Worker, date: string, dayType: "weeklyRest" | "annualLeave") {
    if (!user || !isAdmin || saving) return;
    setSaving(true);
    try {
      await saveHouseCoachShiftsBatch([{
        coachId: coach.id,
        coachName: coach.name,
        date,
        dayType,
        startTime: "00:00",
        endTime: "00:00",
        isOvernightEnd: false,
        note: "",
        createdBy: user.uid,
        updatedBy: user.uid,
      }]);
    } catch (error) {
      toast.error(scheduleErrorMessage(error, "저장 중 오류가 발생했습니다."));
    } finally {
      setSaving(false);
      setCellMenu(null);
    }
  }

  async function removeShift(shift: HouseCoachShift) {
    if (!isAdmin || saving) return;
    setSaving(true);
    try {
      await deleteHouseCoachShift(shift.id);
    } catch (error) {
      toast.error(scheduleErrorMessage(error, "삭제 중 오류가 발생했습니다."));
    } finally {
      setSaving(false);
      setCellMenu(null);
    }
  }

  function cellLabel(shift: HouseCoachShift): { text: string; className: string } {
    const dayType = shift.dayType ?? "work";
    if (dayType === "weeklyRest") return { text: "주휴", className: "bg-sky-100 text-sky-700" };
    if (dayType === "annualLeave") return { text: "연차", className: "bg-emerald-100 text-emerald-700" };
    if (dayType === "education") {
      const hours = typeof shift.educationMinutes === "number" ? Math.round((shift.educationMinutes / 60) * 10) / 10 : 0;
      return { text: `교육 ${hours}h`, className: "bg-amber-100 text-amber-800" };
    }
    const holidayPrefix = holidaySet.has(shift.date) ? "공" : "";
    return {
      text: `${holidayPrefix}${shift.shiftCode ?? shift.startTime}`,
      className: holidayPrefix ? "bg-red-100 text-red-700" : "bg-purple-100 text-purple-700",
    };
  }

  function rowStats(coachId: string) {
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

  const openCellMenu = (e: React.MouseEvent, coach: Worker, date: string) => {
    if (!isAdmin) return;
    setCellMenu({ coach, date, x: e.clientX, y: e.clientY });
  };

  const menuShifts = cellMenu ? (shiftsByCell.get(`${cellMenu.coach.id}|${cellMenu.date}`) ?? []) : [];

  return (
    <div className="space-y-6">
      <SettingsPanelHeader
        title="주거코치 근무표"
        description="셀을 눌러 근무 코드·주휴·연차를 지정합니다. 공휴일 시작 근무는 자동으로 휴일근로(공)로 계산됩니다"
        actions={
          <>
            {/* 양식·가져오기·연차 자동배치는 쓰기 동작이므로 관리자에게만 노출한다. */}
            {isAdmin && (
              <>
                <Button type="button" variant="outline" size="sm" onClick={downloadTemplate} title="이 달의 코치·날짜가 채워진 엑셀 그리드 양식을 내려받습니다">
                  양식
                </Button>
                <Button type="button" variant="secondary" size="sm" onClick={() => setShowImport(true)} title="엑셀 그리드 CSV를 올려 한 번에 등록합니다">
                  가져오기
                </Button>
                <Button type="button" variant="secondary" size="sm" onClick={() => setShowAutoRoster(true)} title="연차 낸 코치의 근무를 같은 조 안에서 주 52시간 이내로 자동 배정합니다">
                  연차 자동배치
                </Button>
              </>
            )}
            <Button type="button" variant="ghost" size="icon" onClick={() => moveMonth(-1)} aria-label="이전 달">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </Button>
            <span className="w-24 text-center text-sm font-semibold text-foreground">
              {year}.{pad2(month)}
            </span>
            <Button type="button" variant="ghost" size="icon" onClick={() => moveMonth(1)} aria-label="다음 달">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </Button>
          </>
        }
      />

      {presets.length === 0 && (
        <div className="rounded-lg border border-amber-300/60 bg-amber-50 p-3 text-sm text-amber-800">
          아직 근무 코드가 없습니다. 아래 &quot;근무 코드 관리&quot;에서 코드(예: N10 = 20:00~익9:00, 휴게 3시간)를 먼저 등록하면
          셀 클릭 한 번으로 근무를 배정할 수 있습니다.
        </div>
      )}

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
                <td colSpan={daysInMonth + 2} className="p-6 text-center text-sm text-muted-foreground">
                  활성 주거코치 계정이 없습니다.
                </td>
              </tr>
            ) : coaches.map((coach) => {
              const stats = rowStats(coach.id);
              return (
                <tr key={coach.id} className="bg-card">
                  <td className="sticky left-0 z-10 bg-card px-3 py-1.5 font-medium text-foreground border-b border-border whitespace-nowrap">
                    {coach.name}
                  </td>
                  {days.map(({ date }) => {
                    const cellShifts = shiftsByCell.get(`${coach.id}|${date}`) ?? [];
                    return (
                      <td key={date} className="p-0 border-b border-l border-border align-top">
                        <button
                          type="button"
                          onClick={(e) => openCellMenu(e, coach, date)}
                          disabled={!isAdmin}
                          className={`w-full min-h-[44px] px-0.5 py-1 flex flex-col items-stretch gap-0.5 transition-colors ${isAdmin ? "hover:bg-muted/50" : "cursor-default"}`}
                          aria-label={`${coach.name} ${date}`}
                        >
                          {cellShifts.map((shift) => {
                            const { text, className } = cellLabel(shift);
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

      {isAdmin && (
        <ConfigEditor coaches={coaches} config={config} />
      )}

      {cellMenu && (
        <div
          ref={menuRef}
          style={{
            position: "fixed",
            top: Math.min(cellMenu.y, typeof window !== "undefined" ? window.innerHeight - 340 : 0),
            left: Math.min(cellMenu.x, typeof window !== "undefined" ? window.innerWidth - 240 : 0),
            zIndex: 100,
          }}
          className="bg-card border border-border rounded-xl shadow-xl py-2 w-56 text-sm animate-in fade-in zoom-in-95 duration-150"
        >
          <p className="px-3 py-1.5 text-xs font-semibold text-foreground border-b border-border">
            {cellMenu.coach.name} · {format(parseISO(cellMenu.date), "M월 d일")}
          </p>
          {menuShifts.length > 0 && (
            <div className="py-1 border-b border-border">
              {menuShifts.map((shift) => {
                const dayType = shift.dayType ?? "work";
                const label = dayType === "work"
                  ? `${shift.shiftCode ?? `${shift.startTime}~${shift.endTime}`}`
                  : HOUSE_COACH_DAY_TYPE_LABELS[dayType];
                return (
                  <div key={shift.id} className="flex items-center gap-1 px-3 py-1">
                    <span className="flex-1 truncate text-foreground">{label}</span>
                    <button
                      type="button"
                      className="px-2 py-1 text-xs text-primary hover:bg-primary/10 rounded"
                      onClick={() => {
                        setModal({ isOpen: true, mode: "edit", date: shift.date, data: shift });
                        setCellMenu(null);
                      }}
                    >
                      편집
                    </button>
                    <button
                      type="button"
                      className="px-2 py-1 text-xs text-destructive hover:bg-destructive/10 rounded"
                      onClick={() => removeShift(shift)}
                      disabled={saving}
                    >
                      삭제
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          <div className="py-1 max-h-48 overflow-y-auto">
            {presets.map((preset) => (
              <button
                key={preset.code}
                type="button"
                onClick={() => quickAssign(cellMenu.coach, cellMenu.date, preset)}
                disabled={saving}
                className="w-full text-left px-3 py-2 hover:bg-purple-50 text-purple-700 font-medium transition-colors"
              >
                {preset.code}
                <span className="ml-1.5 text-xs text-muted-foreground font-normal">
                  {preset.startTime}~{preset.endTime}{preset.isOvernightEnd ? "(익일)" : ""}
                </span>
              </button>
            ))}
          </div>
          <div className="py-1 border-t border-border">
            <button
              type="button"
              onClick={() => quickMarker(cellMenu.coach, cellMenu.date, "weeklyRest")}
              disabled={saving}
              className="w-full text-left px-3 py-2 hover:bg-sky-50 text-sky-700 font-medium transition-colors"
            >
              주휴
            </button>
            <button
              type="button"
              onClick={() => quickMarker(cellMenu.coach, cellMenu.date, "annualLeave")}
              disabled={saving}
              className="w-full text-left px-3 py-2 hover:bg-emerald-50 text-emerald-700 font-medium transition-colors"
            >
              연차
            </button>
            <button
              type="button"
              onClick={() => {
                setModal({ isOpen: true, mode: "create", date: cellMenu.date, data: null });
                setCellMenu(null);
              }}
              className="w-full text-left px-3 py-2 hover:bg-muted text-foreground transition-colors"
            >
              직접 입력·교육…
            </button>
          </div>
        </div>
      )}

      <HouseCoachModal
        state={modal}
        coaches={coaches}
        config={config}
        onClose={() => setModal((s) => ({ ...s, isOpen: false }))}
      />

      {showImport && user && (
        <>
          <button
            type="button"
            aria-label="근무표 가져오기 닫기"
            className="fixed inset-0 bg-black/20 z-30 cursor-default"
            onClick={() => setShowImport(false)}
          />
          <HouseCoachRosterImportPanel
            coaches={coaches}
            presets={presets}
            existingShifts={shifts}
            year={year}
            month={month}
            userUid={user.uid}
            onClose={() => setShowImport(false)}
          />
        </>
      )}

      {showAutoRoster && user && (
        <>
          <button
            type="button"
            aria-label="자동 배치 닫기"
            className="fixed inset-0 bg-black/20 z-30 cursor-default"
            onClick={() => setShowAutoRoster(false)}
          />
          <CoachAutoRosterPanel
            coaches={coaches}
            config={config}
            shifts={shifts}
            holidaySet={holidaySet}
            year={year}
            month={month}
            userUid={user.uid}
            onClose={() => setShowAutoRoster(false)}
          />
        </>
      )}
    </div>
  );
}
