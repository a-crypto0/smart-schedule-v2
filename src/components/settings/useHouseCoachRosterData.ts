// src/components/settings/useHouseCoachRosterData.ts
// HouseCoachRosterPanel의 데이터 구독 계층(해당 월 주거코치 근무·코치 명단·근무코드/파라미터
// config·공휴일)을 분리한 훅. useCalendarData와 같은 패턴 — 구독을 컴포넌트 밖으로 옮기고
// 파생값(holidaySet·presets)까지 계산해 돌려준다. UI 상태는 다루지 않는다(동작 불변 이동).
"use client";
import { useEffect, useMemo, useState } from "react";
import { subscribeHouseCoachConfig, subscribeHouseCoachShiftsByMonth } from "@/services/house-coach.service";
import { subscribeWorkers } from "@/services/settings.service";
import { buildHolidaySet, subscribeHolidaysByYear } from "@/services/holiday.service";
import { hasRole } from "@/utils/roles";
import type { HouseCoachConfig, HouseCoachShift, HouseCoachShiftPreset, Holiday, Worker } from "@/types";

export interface HouseCoachRosterData {
  shifts: HouseCoachShift[];
  coaches: Worker[];
  config: HouseCoachConfig | null;
  holidaySet: Set<string>;
  presets: HouseCoachShiftPreset[];
}

export function useHouseCoachRosterData(
  { year, month }: { year: number; month: number },
): HouseCoachRosterData {
  const [shifts, setShifts] = useState<HouseCoachShift[]>([]);
  const [coaches, setCoaches] = useState<Worker[]>([]);
  const [config, setConfig] = useState<HouseCoachConfig | null>(null);
  const [holidays, setHolidays] = useState<Holiday[]>([]);

  useEffect(() => subscribeHouseCoachShiftsByMonth(year, month, setShifts), [year, month]);
  useEffect(() => subscribeWorkers((all) => setCoaches(all.filter((w) => hasRole(w, "coach")))), []);
  useEffect(() => subscribeHouseCoachConfig(setConfig), []);
  useEffect(() => subscribeHolidaysByYear(year, setHolidays), [year]);

  const holidaySet = useMemo(() => buildHolidaySet(holidays), [holidays]);
  const presets = useMemo(() => config?.presets ?? [], [config]);

  return { shifts, coaches, config, holidaySet, presets };
}
