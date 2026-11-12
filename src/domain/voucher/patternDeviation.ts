// src/domain/voucher/patternDeviation.ts
// 패턴 이탈(조정) 감지 — 스키마 변경 없이 "이 근무가 활성 패턴과 일치하는가"를 동적으로 판정한다.
//
// 목적:
//  1) 달력에서 "패턴과 다른 날(근무 조정한 날)"을 굵은 테두리로 강조 (isScheduleAdjusted).
//  2) 바우처 자동 채우기가 과거 기록에서 "패턴을 벗어난 조정을 어떻게 했는지" 학습
//     (extractAdjustmentTemplates) → 잔여 시간을 그 조정 방식대로 제안.

import { getPatternDates } from "@/domain/voucher/patternApply";
import { isScheduleLearningSource } from "@/domain/schedule/scheduleValidation";
import { carryBreak } from "@/domain/schedule/workCalculation";
import type { Pattern, Schedule } from "@/types";

export interface PatternSlot {
  date: string;
  clientId: string;
  service: string;
  workerId: string;
  startTime: string;
  endTime: string;
  isOvernightEnd: boolean;
}

/** 활성 패턴을 해당 월에 전개해 (날짜×패턴) 슬롯 목록을 만든다. */
export function getPatternSlotsForMonth(
  patterns: Pattern[],
  year: number,
  month: number,
  holidaySet: Set<string>,
): PatternSlot[] {
  const slots: PatternSlot[] = [];
  for (const pattern of patterns) {
    for (const date of getPatternDates(pattern, year, month, holidaySet)) {
      slots.push({
        date,
        clientId: pattern.clientId,
        service: pattern.service,
        workerId: pattern.workerId,
        startTime: pattern.startTime,
        endTime: pattern.endTime,
        isOvernightEnd: pattern.isOvernightEnd ?? false,
      });
    }
  }
  return slots;
}

function slotKey(s: {
  date: string;
  clientId: string;
  service: string;
  workerId: string;
  startTime: string;
  endTime: string;
  isOvernightEnd?: boolean;
}): string {
  return [
    s.date,
    s.clientId,
    s.service,
    s.workerId,
    s.startTime,
    s.endTime,
    s.isOvernightEnd ? 1 : 0,
  ].join("|");
}

/**
 * 근무가 "조정된" 것인지 판정하는 술어(predicate)를 만든다.
 * - 대상자에게 활성 패턴이 하나라도 있어야 판정한다(패턴이 없으면 비교 대상이 없어 조정 아님).
 * - 같은 날짜·대상자·서비스·인력·시작/종료 시각이 패턴 슬롯과 일치하면 "패턴대로"(false),
 *   일치하는 슬롯이 없으면 "조정됨"(true)으로 본다(다른 날 추가·인력 교체·시간 변경 등).
 */
export function buildAdjustmentChecker(
  patterns: Pattern[],
  year: number,
  month: number,
  holidaySet: Set<string>,
): (schedule: Schedule) => boolean {
  const slots = getPatternSlotsForMonth(patterns, year, month, holidaySet);
  const slotKeys = new Set(slots.map(slotKey));
  const clientsWithPattern = new Set(patterns.map((p) => p.clientId));
  return (schedule: Schedule) =>
    clientsWithPattern.has(schedule.clientId) && !slotKeys.has(slotKey(schedule));
}

/** 단건 판정 헬퍼 — 이미 전개한 patternSlots와 대상자 집합으로 조정 여부를 본다. */
export function isScheduleAdjusted(
  schedule: Schedule,
  patternSlots: PatternSlot[],
  clientsWithPattern: Set<string>,
): boolean {
  if (!clientsWithPattern.has(schedule.clientId)) return false;
  const key = slotKey(schedule);
  return !patternSlots.some((slot) => slotKey(slot) === key);
}

function dayOfWeekOf(date: string): number {
  return new Date(`${date}T00:00:00`).getDay();
}

export interface AdjustmentTemplate {
  clientId: string;
  service: string;
  workerId: string;
  workerName: string;
  dayOfWeek: number; // 0=일 ... 6=토
  startTime: string;
  endTime: string;
  isOvernightEnd: boolean;
  /** 과거 근무의 지정 휴게("휴게시간 추가") — 휴게가 다르면 다른 조정으로 센다. */
  breakStart?: string;
  breakEnd?: string;
  count: number; // 과거에 이 조정이 나타난 횟수(빈도)
}

/**
 * 과거 근무 중 "패턴을 벗어난 조정"을 (대상자·서비스·인력·요일·시간) 단위로 집계한다.
 * 패턴 일치 판정은 요일+파라미터 기준이라 과거 월의 공휴일 정보 없이도 동작한다.
 * - 활성 패턴이 없는 대상자의 근무는 제외한다(학습 대상 아님).
 * - 반환은 빈도 내림차순(동률이면 요일·시작시각 순).
 */
export function extractAdjustmentTemplates(
  historySchedules: Schedule[],
  patterns: Pattern[],
): AdjustmentTemplate[] {
  const patternKeys = new Set<string>();
  for (const pattern of patterns) {
    const days = Array.isArray(pattern.dayOfWeek) ? pattern.dayOfWeek : [pattern.dayOfWeek];
    for (const dow of days) {
      patternKeys.add(
        [
          pattern.clientId,
          pattern.service,
          pattern.workerId,
          dow,
          pattern.startTime,
          pattern.endTime,
          pattern.isOvernightEnd ? 1 : 0,
        ].join("|"),
      );
    }
  }
  const clientsWithPattern = new Set(patterns.map((p) => p.clientId));

  const templates = new Map<string, AdjustmentTemplate>();
  for (const s of historySchedules) {
    if (!clientsWithPattern.has(s.clientId)) continue;
    if (!isScheduleLearningSource(s)) continue;
    const dow = dayOfWeekOf(s.date);
    const key = [
      s.clientId,
      s.service,
      s.workerId,
      dow,
      s.startTime,
      s.endTime,
      s.isOvernightEnd ? 1 : 0,
    ].join("|");
    if (patternKeys.has(key)) continue; // 패턴대로 = 조정 아님(패턴에는 지정 휴게가 없다)

    // 지정 휴게는 그 근무 안에 실제로 들어가는 것만 학습한다(서비스가 휴게 공제 대상이 아니면 버린다).
    const breakFields = carryBreak(s, s);
    const templateKey = breakFields.breakStart
      ? `${key}|${breakFields.breakStart}-${breakFields.breakEnd}`
      : key;
    const existing = templates.get(templateKey);
    if (existing) {
      existing.count += 1;
    } else {
      templates.set(templateKey, {
        clientId: s.clientId,
        service: s.service,
        workerId: s.workerId,
        workerName: s.workerName,
        dayOfWeek: dow,
        startTime: s.startTime,
        endTime: s.endTime,
        isOvernightEnd: s.isOvernightEnd ?? false,
        ...breakFields,
        count: 1,
      });
    }
  }

  return [...templates.values()].sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    if (a.dayOfWeek !== b.dayOfWeek) return a.dayOfWeek - b.dayOfWeek;
    return a.startTime.localeCompare(b.startTime);
  });
}
