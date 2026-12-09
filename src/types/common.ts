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
  /** 관리자가 넣은 날 — 불러오기는 이 날을 덮지 않는다(설계 D4-06). 사람만 고치고 지운다 */
  isManual?: boolean;
  /** 불러오기가 정부 자료에 없어 스스로 채운 날(지금은 근로자의날 5/1뿐) — 수동이 아니다 */
  isAutoAdded?: boolean;
}
