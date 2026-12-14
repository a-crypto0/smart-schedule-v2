// src/features/settings/components/coach/useHouseCoachRoster.ts
// 주거코치 근무표의 데이터와 동작 — 보는 달(이동), 그 달 근무·코치·근무 코드·공휴일 구독, 칸 메뉴 상태,
// 칸 지정(근무 코드·주휴·연차) 저장과 삭제. HouseCoachRosterPanel에서 분리(동작 불변, B1 3-E).
// 저장·삭제는 끝나면(실패해도) 칸 메뉴를 닫고, 몰리면(schedule-busy) 안내만 하고 다시 보내지 않는다(사용자 결정 2026-11-18).
"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { shiftFieldsFromPreset } from "@/domain/coach/houseCoachValidation";
import { hasRole } from "@/domain/access/roles";
import { scheduleErrorMessage } from "@/domain/schedule/scheduleErrorMessage";
import { daysInMonth, pad2 } from "@/domain/shared/dateHelpers";
import {
  deleteHouseCoachShift,
  saveHouseCoachShiftsBatch,
  subscribeHouseCoachConfig,
  subscribeHouseCoachShiftsByMonth,
} from "@/services/house-coach.service";
import { subscribeWorkers } from "@/services/worker-directory.service";
import { buildHolidaySet, subscribeHolidaysByYear } from "@/services/holiday.service";
import { useAuth } from "@/lib/auth-context";
import { useCoachPayroll } from "@/features/settings/hooks/useCoachPayroll";
import type { Holiday, HouseCoachConfig, HouseCoachShift, HouseCoachShiftPreset, Worker } from "@/types";

/** 열린 칸 메뉴 — 누른 코치·날짜와 누른 자리(화면 좌표). */
export interface CellMenuState {
  coach: Worker;
  date: string;
  x: number;
  y: number;
}

/** 근무표 한 열(날짜). weekday는 0=일요일. */
export interface RosterDay {
  day: number;
  date: string;
  weekday: number;
}

/** `코치id|날짜` → 그 칸의 기록(구독 순서). */
export function rosterCellKey(coachId: string, date: string): string {
  return `${coachId}|${date}`;
}

/** 칸에 근무 코드 한 번 누르기 — 코드의 시간·휴게를 그대로 싣는다(휴게 0분도 키째 0 — 빠지면 급여가 60분을 공제한다, A6-001). */
function presetShiftInput(coach: Worker, date: string, preset: HouseCoachShiftPreset, uid: string) {
  return {
    coachId: coach.id,
    coachName: coach.name,
    date,
    ...shiftFieldsFromPreset(preset),
    note: "",
    createdBy: uid,
    updatedBy: uid,
  };
}

/** 칸에 주휴·연차 표시 — 시간 없는 00:00~00:00 마커. */
function markerShiftInput(coach: Worker, date: string, dayType: "weeklyRest" | "annualLeave", uid: string) {
  return {
    coachId: coach.id,
    coachName: coach.name,
    date,
    dayType,
    startTime: "00:00",
    endTime: "00:00",
    isOvernightEnd: false,
    note: "",
    createdBy: uid,
    updatedBy: uid,
  };
}

export function useHouseCoachRoster() {
  const { user } = useAuth();
  // 이 화면은 관리자 메뉴에만 있다(navigation의 adminOnly — 주소로 열어도 resolveSettingsTab이 첫 화면으로 돌린다).
  // 아래 isAdmin 분기(읽기 전용 칸·쓰기 단추 숨김·저장 전 확인)는 다른 역할이 열었을 때의 방어로 남긴다 — 최종 방어는
  // 관리자 전용 API(/api/house-coach-shifts·house-coach-config)와 rules다(A6-085). 지우려면 HouseCoachRosterPanel.behaviour.test의 비관리자 사례도 함께.
  const isAdmin = hasRole(user, "admin");
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [shifts, setShifts] = useState<HouseCoachShift[]>([]);
  const [coaches, setCoaches] = useState<Worker[]>([]);
  const [config, setConfig] = useState<HouseCoachConfig | null>(null);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [cellMenu, setCellMenu] = useState<CellMenuState | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => subscribeHouseCoachShiftsByMonth(year, month, setShifts), [year, month]);
  useEffect(
    () => subscribeWorkers((all) => setCoaches(all.filter((w) => hasRole(w, "coach"))), { usersFallback: isAdmin }),
    [isAdmin],
  );
  useEffect(() => subscribeHouseCoachConfig(setConfig), []);
  const coachPay = useCoachPayroll(config, isAdmin);
  useEffect(() => subscribeHolidaysByYear(year, setHolidays), [year]);

  const closeCellMenu = useCallback(() => setCellMenu(null), []);

  const holidaySet = useMemo(() => buildHolidaySet(holidays), [holidays]);
  const presets = useMemo(() => config?.presets ?? [], [config]);
  const dayCount = daysInMonth(year, month);
  const days = useMemo<RosterDay[]>(() => Array.from({ length: dayCount }, (_, i) => {
    const date = `${year}-${pad2(month)}-${pad2(i + 1)}`;
    return { day: i + 1, date, weekday: new Date(year, month - 1, i + 1).getDay() };
  }), [year, month, dayCount]);

  const shiftsByCell = useMemo(() => {
    const map = new Map<string, HouseCoachShift[]>();
    for (const shift of shifts) {
      const key = rosterCellKey(shift.coachId, shift.date);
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

  function openCellMenu(coach: Worker, date: string, x: number, y: number) {
    if (!isAdmin) return;
    setCellMenu({ coach, date, x, y });
  }

  /** 저장·삭제 한 번 — 끝나면(실패해도) 칸 메뉴를 닫는다. 저장 중 중복 호출은 막지 않으니 부르는 쪽이 `saving`을 먼저 본다. */
  async function runWrite(write: () => Promise<unknown>, fallback: string) {
    setSaving(true);
    try {
      await write();
    } catch (error) {
      toast.error(scheduleErrorMessage(error, fallback));
    } finally {
      setSaving(false);
      setCellMenu(null);
    }
  }

  async function quickAssign(coach: Worker, date: string, preset: HouseCoachShiftPreset) {
    if (!user || !isAdmin || saving) return;
    await runWrite(() => saveHouseCoachShiftsBatch([presetShiftInput(coach, date, preset, user.uid)]), "저장 중 오류가 발생했습니다.");
  }

  async function quickMarker(coach: Worker, date: string, dayType: "weeklyRest" | "annualLeave") {
    if (!user || !isAdmin || saving) return;
    await runWrite(() => saveHouseCoachShiftsBatch([markerShiftInput(coach, date, dayType, user.uid)]), "저장 중 오류가 발생했습니다.");
  }

  async function removeShift(shift: HouseCoachShift) {
    if (!isAdmin || saving) return;
    await runWrite(() => deleteHouseCoachShift(shift.id), "삭제 중 오류가 발생했습니다.");
  }

  const menuShifts = cellMenu ? (shiftsByCell.get(rosterCellKey(cellMenu.coach.id, cellMenu.date)) ?? []) : [];

  return {
    user, isAdmin, year, month, moveMonth,
    shifts, coaches, config, coachPay, presets, holidaySet, days, shiftsByCell,
    cellMenu, menuShifts, openCellMenu, closeCellMenu,
    saving, quickAssign, quickMarker, removeShift,
  };
}
