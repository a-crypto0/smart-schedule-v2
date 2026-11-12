// src/domain/schedule/autoRosterCandidates.ts
// "어디에 근무를 놓아 볼까" — 후보 자리를 만든다. 놓을 수 있는지는 autoRosterConstraints가 본다.
//
// 근거는 셋이고, 이 순서가 곧 신뢰도 순서다.
//   ① 활성 패턴          — 사회복지사가 직접 정한 반복. 그대로 재현한다.
//   ② 과거 조정 이력      — 패턴을 벗어나 실제로 해 온 방식(extractAdjustmentTemplates).
//   ③ 이용 가능 시간대     — 패턴도 이력도 없는 신규 대상자의 **유일한** 근거.
//
// ③이 이번에 새로 생긴 축이다. 전에는 ②까지만 있어서 이력이 없는 대상자는 `noHistory`로
// 나오고 한 건도 못 채웠다 — 정작 손이 제일 많이 가는 경우였다.

import { getPatternDates } from "@/domain/voucher/patternApply";
import { extractAdjustmentTemplates } from "@/domain/voucher/patternDeviation";
import { inferSessionMinutes } from "@/domain/schedule/sessionLength";
import { toMinutes } from "@/domain/schedule/timeMath";
import { pad2 } from "@/domain/shared/dateHelpers";
import type { Candidate } from "@/domain/schedule/autoRosterConstraints";
import type { Client, Pattern, Schedule, TimeWindow } from "@/types";

/** 후보 하나 + 어떤 근거에서 나왔는지. 화면의 "이유" 문구가 여기서 나온다. */
export interface CandidateWithReason {
  candidate: Candidate;
  reason: string;
  /** 패턴에서 나온 후보인가 — 1안은 이것만 쓴다. */
  fromPattern: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function datesOfMonth(year: number, month: number): string[] {
  const dates: string[] = [];
  const dayCount = new Date(year, month, 0).getDate();
  for (let day = 1; day <= dayCount; day += 1) {
    dates.push(`${year}-${pad2(month)}-${pad2(day)}`);
  }
  return dates;
}

function dayOfWeekOf(date: string): number {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day).getDay();
}

function minutesToTime(minutes: number): string {
  return `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;
}

/** 패턴을 그 달의 날짜로 펼친다 — 기존 패턴 적용과 같은 함수를 쓴다. */
export function patternCandidates(
  patterns: Pattern[],
  year: number,
  month: number,
  holidaySet: Set<string>,
): CandidateWithReason[] {
  return patterns
    .filter((pattern) => pattern.isActive)
    .flatMap((pattern) =>
      getPatternDates(pattern, year, month, holidaySet).map((date) => ({
        candidate: {
          date,
          clientId: pattern.clientId,
          workerId: pattern.workerId,
          service: pattern.service,
          startTime: pattern.startTime,
          endTime: pattern.endTime,
          isOvernightEnd: pattern.isOvernightEnd ?? false,
        },
        reason: "패턴 유지",
        fromPattern: true,
      })),
    );
}

/**
 * 과거 조정 이력을 그 달의 같은 요일에 재현한다.
 * 빈도가 높은 조정부터 — 자주 하던 방식이 그 대상자의 실제 습관에 가깝다.
 */
export function historyCandidates(
  clientId: string,
  historySchedules: Schedule[],
  patterns: Pattern[],
  year: number,
  month: number,
): CandidateWithReason[] {
  const templates = extractAdjustmentTemplates(historySchedules, patterns)
    .filter((template) => template.clientId === clientId);

  return templates.flatMap((template) =>
    datesOfMonth(year, month)
      .filter((date) => dayOfWeekOf(date) === template.dayOfWeek)
      .map((date) => ({
        candidate: {
          date,
          clientId: template.clientId,
          workerId: template.workerId,
          service: template.service,
          startTime: template.startTime,
          endTime: template.endTime,
          isOvernightEnd: template.isOvernightEnd,
          // 학습한 조정에 지정 휴게가 있었으면 그대로 재현한다(패턴·가용 시간대 후보는 만들지 않는다).
          ...(template.breakStart && template.breakEnd && { breakStart: template.breakStart, breakEnd: template.breakEnd }),
        },
        reason: "과거 조정 이력",
        fromPattern: false,
      })),
  );
}

/**
 * 이용 가능 시간대에서 후보를 만든다 — **패턴도 이력도 없는 대상자의 유일한 근거**.
 *
 * 구간의 앞쪽부터 1회 이용시간만큼 잘라 하나씩 낸다. 뒤쪽부터 잘라도 되지만, 앞쪽이
 * 사람이 근무표를 짤 때의 습관(이른 시간부터 채운다)에 가깝고 결과가 예측 가능하다.
 * 자정 넘김은 만들지 않는다 — 야간 근무는 사람이 판단할 일이지 자동으로 만들 것이 아니다.
 */
export function availabilityCandidates(
  client: Client,
  workerId: string,
  service: string,
  sessionMinutes: number,
  year: number,
  month: number,
): CandidateWithReason[] {
  const windows = client.availableWindows;
  if (windows === undefined || sessionMinutes <= 0) return [];

  return datesOfMonth(year, month).flatMap((date) => {
    const dayWindows: TimeWindow[] = windows[dayOfWeekOf(date)] ?? [];
    return dayWindows.flatMap((window) => {
      const start = toMinutes(window.startTime);
      const end = toMinutes(window.endTime);
      if (end - start < sessionMinutes) return [];
      return [{
        candidate: {
          date,
          clientId: client.id,
          workerId,
          service,
          startTime: minutesToTime(start),
          endTime: minutesToTime(start + sessionMinutes),
          isOvernightEnd: false,
        },
        reason: "이용 가능 시간대",
        fromPattern: false,
      }];
    });
  });
}

/**
 * 대상자 한 명의 후보를 근거 순서대로 모아 **날짜 순**으로 돌려준다.
 *
 * 날짜 순이 중요하다. 근거 순으로 순회하면 "패턴을 한 달치 다 깐 다음 이력을 깐다"가 되어
 * 배정이 월초에 몰린다. 사용자 기대는 "월말부터 부족해진다"이다
 * (patternBudgetPlan이 같은 이유로 날짜 순 순회를 택했다).
 */
export function buildClientCandidates(args: {
  client: Client;
  patterns: Pattern[];
  historySchedules: Schedule[];
  year: number;
  month: number;
  holidaySet: Set<string>;
  /** 이용 가능 시간대 후보에 쓸 인력·서비스. 없으면 그 축은 만들지 않는다. */
  fallbackWorkerId?: string;
  fallbackService?: string;
}): CandidateWithReason[] {
  const { client, patterns, historySchedules, year, month, holidaySet } = args;
  const clientPatterns = patterns.filter((pattern) => pattern.clientId === client.id);

  const fromPatterns = patternCandidates(clientPatterns, year, month, holidaySet);
  const fromHistory = historyCandidates(client.id, historySchedules, patterns, year, month);

  let fromAvailability: CandidateWithReason[] = [];
  if (fromPatterns.length === 0 && fromHistory.length === 0
    && args.fallbackWorkerId && args.fallbackService) {
    const sessionMinutes = inferSessionMinutes(client.id, patterns, historySchedules, client);
    if (sessionMinutes !== undefined) {
      fromAvailability = availabilityCandidates(
        client, args.fallbackWorkerId, args.fallbackService, sessionMinutes, year, month,
      );
    }
  }

  return [...fromPatterns, ...fromHistory, ...fromAvailability].sort((a, b) => {
    const byDate = a.candidate.date.localeCompare(b.candidate.date);
    if (byDate !== 0) return byDate;
    // 같은 날짜면 근거가 강한 것(패턴) 먼저, 그 다음 시작 시각 순.
    if (a.fromPattern !== b.fromPattern) return a.fromPattern ? -1 : 1;
    return a.candidate.startTime.localeCompare(b.candidate.startTime);
  });
}

/** 같은 자리(날짜·대상자·서비스·시각)를 두 근거가 함께 내면 하나만 남긴다. */
export function dedupeCandidates(items: CandidateWithReason[]): CandidateWithReason[] {
  const seen = new Set<string>();
  const result: CandidateWithReason[] = [];
  for (const item of items) {
    const { date, clientId, service, workerId, startTime, endTime } = item.candidate;
    const key = [date, clientId, service, workerId, startTime, endTime].join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

/** 그 날짜가 이 달에 속하는지 — 자정 넘김 후보가 월 경계를 넘지 않게 한다. */
export function isWithinMonth(date: string, year: number, month: number): boolean {
  return date.startsWith(`${year}-${pad2(month)}-`);
}

/** 두 날짜 사이의 일 수(정렬·근접도 계산용). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
}
