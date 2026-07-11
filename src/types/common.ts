// src/types/common.ts
// 도메인 공통 스칼라·모달·달력 레이어 타입.

export type DateString = string;   // "YYYY-MM-DD"
export type TimeString = string;   // "HH:MM"
export type ISOTimestamp = string;

export type ModalMode = "create" | "edit";

export interface CalendarLayers {
  schedule: boolean;
  todo: boolean;
  coach: boolean;
}

export interface Holiday {
  date: DateString;
  name: string;
  isManual?: boolean;
}
