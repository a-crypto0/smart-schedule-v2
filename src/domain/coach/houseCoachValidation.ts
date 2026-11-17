// src/domain/coach/houseCoachValidation.ts
// 주거코치 근무 쓰기 입력 검증 — 순수 로직 (api/house-coach-shifts POST가 사용).
// dayType(근무/주휴/연차/교육) 분기와 마커 시간 고정(00:00) 규칙을 담는다.
// 근무 코드 프리셋을 쓰기 입력으로 옮기는 헬퍼(근무표 칸 지정·CSV 가져오기 공용)도 여기 둔다.

import {
  isConsistentTimeRange,
  isValidDateString,
  isValidTimeString,
} from "@/domain/schedule/scheduleMutation";
import { isValidFirestoreDocumentId } from "@/domain/shared/documentId";
import { MINUTES_PER_DAY } from "@/domain/schedule/timeMath";
import type { HouseCoachDayType, HouseCoachShift, HouseCoachShiftPreset } from "@/types";
import { isValidFreeText } from "@/domain/shared/inputLimits";

export type HouseCoachShiftInput = Pick<HouseCoachShift,
  "coachId" | "date" | "startTime" | "endTime" | "isOvernightEnd" | "note"
> & {
  id?: string;
  dayType?: HouseCoachDayType;
  shiftCode?: string;
  breakMinutes?: number;
  nightBreakMinutes?: number;
  educationMinutes?: number;
};

const DAY_TYPES = new Set<HouseCoachDayType>(["work", "weeklyRest", "annualLeave", "education"]);

/** 교육·회의 기록을 새로 만들 때(또는 시간이 없는 기록을 열 때) 근무 창이 채우는 시간(분). 저장값은 사람이 고친다. */
export const COACH_DEFAULT_EDUCATION_MINUTES = 60;

export function dayTypeOf(item: { dayType?: HouseCoachDayType }): HouseCoachDayType {
  return item.dayType ?? "work";
}

export function validateShiftInput(value: unknown): HouseCoachShiftInput {
  const item = value as Partial<HouseCoachShiftInput>;
  if (
    !item ||
    typeof item.coachId !== "string" ||
    !isValidFirestoreDocumentId(item.coachId) ||
    typeof item.date !== "string" ||
    !isValidDateString(item.date) ||
    !isValidFreeText(item.note) ||
    (item.id !== undefined && (typeof item.id !== "string" || !isValidFirestoreDocumentId(item.id))) ||
    (item.dayType !== undefined && !DAY_TYPES.has(item.dayType))
  ) {
    throw new Error("invalid-house-coach-shift-input");
  }

  const dayType = dayTypeOf(item);
  const base = {
    ...(typeof item.id === "string" && { id: item.id }),
    coachId: item.coachId,
    date: item.date,
    note: item.note,
  };

  // 마커(주휴/연차/교육·회의)는 시간이 없는 하루 단위 기록.
  // orderBy(startTime) 쿼리에서 빠지지 않도록 시간을 00:00으로 고정 저장한다.
  if (dayType !== "work") {
    if (dayType === "education") {
      if (
        typeof item.educationMinutes !== "number" ||
        !Number.isFinite(item.educationMinutes) ||
        item.educationMinutes <= 0 ||
        item.educationMinutes > MINUTES_PER_DAY
      ) {
        throw new Error("invalid-house-coach-shift-input");
      }
    } else if (item.educationMinutes !== undefined) {
      throw new Error("invalid-house-coach-shift-input");
    }
    return {
      ...base,
      dayType,
      startTime: "00:00",
      endTime: "00:00",
      isOvernightEnd: false,
      ...(dayType === "education" && { educationMinutes: Math.round(item.educationMinutes as number) }),
    };
  }

  if (
    typeof item.startTime !== "string" ||
    !isValidTimeString(item.startTime) ||
    typeof item.endTime !== "string" ||
    !isValidTimeString(item.endTime) ||
    typeof item.isOvernightEnd !== "boolean" ||
    (item.shiftCode !== undefined && (typeof item.shiftCode !== "string" || item.shiftCode.length === 0 || item.shiftCode.length > 20)) ||
    (item.breakMinutes !== undefined && (typeof item.breakMinutes !== "number" || item.breakMinutes < 0 || item.breakMinutes > MINUTES_PER_DAY)) ||
    (item.nightBreakMinutes !== undefined && (
      typeof item.nightBreakMinutes !== "number" ||
      item.nightBreakMinutes < 0 ||
      item.nightBreakMinutes > (item.breakMinutes ?? 0)
    ))
  ) {
    throw new Error("invalid-house-coach-shift-input");
  }
  if (!isConsistentTimeRange(item.startTime, item.endTime, item.isOvernightEnd)) {
    throw new Error("invalid-time-range");
  }
  return {
    ...base,
    startTime: item.startTime,
    endTime: item.endTime,
    isOvernightEnd: item.isOvernightEnd,
    ...(typeof item.shiftCode === "string" && { shiftCode: item.shiftCode }),
    ...(typeof item.breakMinutes === "number" && { breakMinutes: item.breakMinutes }),
    ...(typeof item.nightBreakMinutes === "number" && { nightBreakMinutes: item.nightBreakMinutes }),
  };
}

/**
 * 근무 코드 프리셋 → 근무 쓰기 입력의 시간·휴게 필드.
 * 휴게 0분도 키를 빼지 않고 0으로 싣는다 — 서버가 문서를 통째로 바꾸므로 키가 빠지면
 * 급여가 레거시 기본값(휴게 60분)을 공제한다(A6-001).
 */
export function shiftFieldsFromPreset(preset: HouseCoachShiftPreset) {
  return {
    startTime: preset.startTime,
    endTime: preset.endTime,
    isOvernightEnd: preset.isOvernightEnd,
    shiftCode: preset.code,
    breakMinutes: preset.breakMinutes,
    nightBreakMinutes: preset.nightBreakMinutes,
  };
}
