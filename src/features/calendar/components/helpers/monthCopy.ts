// src/features/calendar/components/helpers/monthCopy.ts
// 지난달 근무표 복사 — 엑셀의 "지난달 시트 복사" 워크플로 대체.
// 날짜는 주차+요일 정렬로 대응시킨다: 지난달 2번째 월요일 → 이번 달 2번째 월요일.
// 대응 날짜가 없는 주차(예: 5번째 금요일)는 건너뛰고, 겹침은 기존 패턴 적용과 같은 규칙으로 건너뛴다.
import { checkClientOverlap, checkWorkerOverlap } from "@/domain/schedule/overlap";
import { carryBreak, type WorkCalcInput } from "@/domain/schedule/workCalculation";
import type { Schedule } from "@/types";

export interface MonthCopyPlanInput {
  /** 지난달(원본) 근무 — 호출부에서 원본 월로 이미 필터한 목록 */
  sourceSchedules: Schedule[];
  targetYear: number;
  targetMonth: number; // 1~12
  /** 충돌 검사용 기존 근무 (대상 월 포함 범위) */
  existingSchedules: Schedule[];
  holidaySet: Set<string>;
  /** true면 대상 날짜가 공휴일인 근무는 건너뜀 */
  skipHolidays: boolean;
}

export interface MonthCopyEntry {
  source: Schedule;
  targetDate: string;
}

export interface MonthCopyPlan {
  /** 생성 예정 */
  items: MonthCopyEntry[];
  /** 대상 날짜의 기존/계획 근무와 겹쳐 건너뜀 */
  conflicts: MonthCopyEntry[];
  /** 대응 날짜 없음(주차 소멸) 또는 공휴일 제외로 건너뜀 */
  dropped: Schedule[];
}

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * 원본 날짜를 "그 달의 N번째 X요일" 규칙으로 대상 월 날짜에 대응.
 * 대상 월에 N번째 X요일이 없으면 null.
 */
export function mapDateByWeekAndDow(
  sourceDate: string,
  targetYear: number,
  targetMonth: number,
): string | null {
  const d = new Date(`${sourceDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  const dow = d.getDay();
  const nth = Math.floor((d.getDate() - 1) / 7); // 0-based: 0 = 첫 번째 해당 요일
  const first = new Date(targetYear, targetMonth - 1, 1);
  const offset = (dow - first.getDay() + 7) % 7;
  const day = 1 + offset + nth * 7;
  const target = new Date(targetYear, targetMonth - 1, day);
  if (target.getMonth() !== targetMonth - 1) return null;
  return `${targetYear}-${pad(targetMonth)}-${pad(day)}`;
}

/**
 * 복사할 근무 1건의 계산 입력 — 날짜만 바꾸고 지정 휴게는 그대로 싣는다.
 * 미리보기(소프트 한도)·하드 한도·저장값이 모두 이것을 써야 휴게가 빠진 채 시간이 늘지 않는다.
 */
export function copyWorkInput(source: Schedule, targetDate: string): WorkCalcInput {
  const work = {
    date: targetDate,
    startTime: source.startTime,
    endTime: source.endTime,
    service: source.service,
    isOvernightEnd: source.isOvernightEnd ?? false,
  };
  return { ...work, ...carryBreak(source, work) };
}

function toPlannedSchedule(source: Schedule, targetDate: string): Schedule {
  return {
    ...source,
    id: `planned-copy-${source.id}-${targetDate}`,
    date: targetDate,
    // 2인 동시 지원은 1회성 예외라 복사하지 않는다 — 짝의 다른 한 건은 겹침으로 건너뛴다.
    // 지정 휴게(breakStart·breakEnd)는 근무의 일부라 펼친 그대로 따라간다.
    pairSupport: undefined,
  };
}

export function buildMonthCopyPlan({
  sourceSchedules,
  targetYear,
  targetMonth,
  existingSchedules,
  holidaySet,
  skipHolidays,
}: MonthCopyPlanInput): MonthCopyPlan {
  const items: MonthCopyEntry[] = [];
  const conflicts: MonthCopyEntry[] = [];
  const dropped: Schedule[] = [];

  // 시니어 공휴일 자동 카운트 행은 근무가 아니므로 복사 대상에서 제외
  const sources = sourceSchedules
    .filter((s) => !s.isPublicHolidaySession)
    .sort((a, b) => {
      const byDate = a.date.localeCompare(b.date);
      if (byDate !== 0) return byDate;
      return a.startTime.localeCompare(b.startTime);
    });

  const planned = [...existingSchedules];

  for (const source of sources) {
    const targetDate = mapDateByWeekAndDow(source.date, targetYear, targetMonth);
    if (!targetDate || (skipHolidays && holidaySet.has(targetDate))) {
      dropped.push(source);
      continue;
    }

    const slots = planned.map((s) => ({
      date: s.date,
      startTime: s.startTime,
      endTime: s.endTime,
      isOvernightEnd: s.isOvernightEnd,
      workerId: s.workerId,
      clientId: s.clientId,
      service: s.service,
      id: s.id,
    }));
    const slot = {
      date: targetDate,
      startTime: source.startTime,
      endTime: source.endTime,
      isOvernightEnd: source.isOvernightEnd,
      workerId: source.workerId,
      clientId: source.clientId,
      service: source.service,
    };
    if (checkWorkerOverlap(slot, slots).hasOverlap || checkClientOverlap(slot, slots).hasOverlap) {
      conflicts.push({ source, targetDate });
    } else {
      items.push({ source, targetDate });
      planned.push(toPlannedSchedule(source, targetDate));
    }
  }

  return { items, conflicts, dropped };
}
