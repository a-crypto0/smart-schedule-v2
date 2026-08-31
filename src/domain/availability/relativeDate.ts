// src/domain/availability/relativeDate.ts
// "셋째 주 화요일" 같은 **표현**을 그 달의 실제 날짜로 바꾼다.
//
// ⚠️ 이 파일이 있는 이유: **LLM에게 날짜를 계산시키지 않기 위해서**다. 모델은 원문에서
// "셋째 주 화요일"이라는 표현만 뽑고, 그것이 9월 몇 일인지는 여기서 정한다. 산술을 코드로
// 미는 것이 이 기능의 정확도를 정한다 — 날짜를 틀리면 엉뚱한 날 근무가 빠지는데,
// 사람은 그걸 근무표를 다 짠 뒤에야 발견한다.
//
// 네트워크도 모델도 모른다. 순수 함수라 fixture로 전부 고정할 수 있다.

import { pad2 } from "@/domain/shared/dateHelpers";

/** 0=일 … 6=토 (저장소 전체가 쓰는 요일 표기) */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/**
 * 모델이 뽑아 오는 날짜 표현. 절대 날짜는 여기 없다 — 그건 코드가 만든다.
 */
export type DateSpec =
  /** "15일" — 그 달의 며칠 */
  | { kind: "day"; day: number }
  /** "10일부터 12일까지" */
  | { kind: "dayRange"; fromDay: number; toDay: number }
  /** "셋째 주 화요일". nth는 1~5, -1이면 마지막 */
  | { kind: "nthWeekday"; nth: number; weekday: Weekday }
  /** "매주 화요일" — 그 달의 모든 화요일 */
  | { kind: "everyWeekday"; weekday: Weekday };

function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

function toDateString(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function weekdayOf(year: number, month: number, day: number): number {
  return new Date(year, month - 1, day).getDay();
}

/** 그 달의 모든 해당 요일 날짜(오름차순). */
function datesOfWeekday(year: number, month: number, weekday: Weekday): string[] {
  const dates: string[] = [];
  for (let day = 1; day <= daysInMonth(year, month); day += 1) {
    if (weekdayOf(year, month, day) === weekday) dates.push(toDateString(year, month, day));
  }
  return dates;
}

/**
 * 표현 하나를 그 달의 날짜 목록으로. 그 달에 없는 날(2월 31일, 다섯째 주 화요일이 없는 달)은
 * **조용히 빈 배열**이 된다 — 화면이 "해석 결과 0건"으로 보여주고 사람이 판단한다.
 * 억지로 가까운 날로 밀면 엉뚱한 날에 근무가 빠진다.
 */
export function resolveDateSpec(spec: DateSpec, year: number, month: number): string[] {
  const lastDay = daysInMonth(year, month);

  switch (spec.kind) {
    case "day":
      return spec.day >= 1 && spec.day <= lastDay ? [toDateString(year, month, spec.day)] : [];

    case "dayRange": {
      const from = Math.max(1, spec.fromDay);
      const to = Math.min(lastDay, spec.toDay);
      if (from > to) return [];
      const dates: string[] = [];
      for (let day = from; day <= to; day += 1) dates.push(toDateString(year, month, day));
      return dates;
    }

    case "everyWeekday":
      return datesOfWeekday(year, month, spec.weekday);

    case "nthWeekday": {
      const all = datesOfWeekday(year, month, spec.weekday);
      if (spec.nth === -1) return all.length > 0 ? [all[all.length - 1]] : [];
      const index = spec.nth - 1;
      return index >= 0 && index < all.length ? [all[index]] : [];
    }
  }
}

/** 여러 표현을 합쳐 중복 없이 오름차순으로. */
export function resolveDateSpecs(specs: DateSpec[], year: number, month: number): string[] {
  const dates = new Set<string>();
  for (const spec of specs) {
    for (const date of resolveDateSpec(spec, year, month)) dates.add(date);
  }
  return [...dates].sort();
}

/** 표현이 그 자체로 말이 되는가(그 달에 존재하는지와는 별개). */
export function isValidDateSpec(value: unknown): value is DateSpec {
  if (typeof value !== "object" || value === null) return false;
  const spec = value as Record<string, unknown>;
  const isWeekday = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 6;
  const isDay = (v: unknown) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 31;

  switch (spec.kind) {
    case "day": return isDay(spec.day);
    case "dayRange": return isDay(spec.fromDay) && isDay(spec.toDay);
    case "everyWeekday": return isWeekday(spec.weekday);
    case "nthWeekday":
      return isWeekday(spec.weekday)
        && Number.isInteger(spec.nth)
        && ((spec.nth as number) >= 1 && (spec.nth as number) <= 5 || spec.nth === -1);
    default: return false;
  }
}

/** 사람이 검토 화면에서 읽을 표현 설명. */
const WEEKDAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"] as const;

export function describeDateSpec(spec: DateSpec): string {
  switch (spec.kind) {
    case "day": return `${spec.day}일`;
    case "dayRange": return `${spec.fromDay}~${spec.toDay}일`;
    case "everyWeekday": return `매주 ${WEEKDAY_LABELS[spec.weekday]}요일`;
    case "nthWeekday":
      return spec.nth === -1
        ? `마지막 ${WEEKDAY_LABELS[spec.weekday]}요일`
        : `${spec.nth}번째 ${WEEKDAY_LABELS[spec.weekday]}요일`;
  }
}
