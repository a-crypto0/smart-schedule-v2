// src/domain/availability/availability.ts
// 가용성 판정 — "이 인력이 이 시각에 근무 가능한가", "이 대상자가 이 시각에 이용 가능한가".
//
// ⚠️ 가장 틀리기 쉬운 규칙: **"미설정"과 "불가"는 다르다** — windows === undefined는 제약 없음(항상 통과),
// 요일 키가 없으면 그 요일 불가. 정본: `src/types/availability.ts` 머리 주석.
//
// ⚠️ 자정 넘김 근무는 **두 날짜 모두** 판정한다. 한 문서가 두 날짜에 걸치므로 시작일만
// 보면 익일 새벽이 상대의 불가 시간대에 걸쳐도 통과한다
// (docs/errors.md 2026-08-09 자정 분할 사고와 같은 계열).

import { MINUTES_PER_DAY, splitAtMidnight, toMinutes } from "@/domain/schedule/timeMath";
import type { ApiErrorCode } from "@/domain/shared/apiErrorCodes";
import { sortBlocks } from "@/domain/availability/unavailableBlocks";
import type { Client, MonthAvailability, TimeWindow, UnavailableBlock, WeeklyWindows } from "@/types";

/** 한 요일에 넣을 수 있는 구간 수 상한 — 입력 실수와 문서 비대를 함께 막는다. */
export const MAX_WINDOWS_PER_DAY = 6;
/** 한 인력의 한 달 근무 불가 건수 상한. */
export const MAX_UNAVAILABLE_BLOCKS_PER_MONTH = 62;
/**
 * 근무 불가 사유 글자 수 상한(앞뒤 공백을 뗀 길이) — "병원"·"개인사정"·"교육" 같은 짧은 라벨만 받는다. 사회복지사 전원이 읽는
 * 문서라(B5-022) 병명 같은 상세는 넣지 않는다. 손으로 적는 칸·AI 해석·서버 저장이 이 하나를 쓴다(설계 D4-07).
 * 이보다 긴 옛 값은 읽기만 된다 — 그 달을 다시 저장하려면 화면이 먼저 줄이게 한다(`findLongReasonBlocks`).
 */
export const MAX_UNAVAILABLE_REASON_LENGTH = 20;
/** 근무 불가 월 문서 id `YYYY-MM` — 관리 화면 API와 지원인력 '내 근무 불가' API가 같은 형식만 받는다. */
export const AVAILABILITY_MONTH_KEY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

type WorkerUnavailableReason = "unavailable-day" | "unavailable-window" | "outside-weekly";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-4]):[0-5]\d$/;

/** "HH:MM"이 형식에 맞고 0~24:00 범위인가. 24:00은 자정까지를 뜻해 허용한다. */
export function isValidTimeString(value: unknown): value is string {
  if (typeof value !== "string" || !TIME_PATTERN.test(value)) return false;
  const minutes = toMinutes(value);
  return minutes >= 0 && minutes <= MINUTES_PER_DAY;
}

function isValidDateString(value: unknown): value is string {
  return typeof value === "string" && DATE_PATTERN.test(value);
}

function dayOfWeekOf(date: string): number {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day).getDay();
}

/** 겹치거나 맞닿은 구간을 합친다. 포함 판정을 구간 하나로 끝내기 위한 전처리다. */
function mergeWindows(windows: TimeWindow[]): Array<{ start: number; end: number }> {
  const ranges = windows
    .map((w) => ({ start: toMinutes(w.startTime), end: toMinutes(w.endTime) }))
    .filter((r) => r.end > r.start)
    .sort((a, b) => a.start - b.start);

  const merged: Array<{ start: number; end: number }> = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
    else merged.push({ ...range });
  }
  return merged;
}

/**
 * 근무 구간이 요일별 가능 구간 안에 **완전히** 들어가는가.
 * 자정 넘김이면 나뉜 조각이 각자 자기 날짜의 구간에 들어가야 한다.
 */
export function fitsWeeklyWindows(
  windows: WeeklyWindows | undefined,
  date: string,
  startTime: string,
  endTime: string,
  isOvernightEnd: boolean,
): boolean {
  if (windows === undefined) return true; // 미설정 = 제약 없음

  for (const segment of splitAtMidnight(date, startTime, endTime, isOvernightEnd)) {
    const dayWindows = windows[dayOfWeekOf(segment.date)];
    if (dayWindows === undefined || dayWindows.length === 0) return false; // 그 요일 불가
    const merged = mergeWindows(dayWindows);
    const covered = merged.some((r) => r.start <= segment.startMin && segment.endMin <= r.end);
    if (!covered) return false;
  }
  return true;
}

/** 근무 불가 블록이 그 조각과 겹치는가. 시간이 없는 블록은 종일 불가다. */
function blockHitsSegment(
  block: UnavailableBlock,
  segment: { date: string; startMin: number; endMin: number },
): WorkerUnavailableReason | null {
  if (block.date !== segment.date) return null;
  if (block.startTime === undefined || block.endTime === undefined) return "unavailable-day";
  const blockStart = toMinutes(block.startTime);
  const blockEnd = toMinutes(block.endTime);
  // 길이 0짜리 근무 조각도 블록 안에 있으면 불가로 본다.
  const overlaps = segment.startMin === segment.endMin
    ? blockStart <= segment.startMin && segment.startMin < blockEnd
    : segment.startMin < blockEnd && blockStart < segment.endMin;
  return overlaps ? "unavailable-window" : null;
}

interface AvailabilityCheck {
  ok: boolean;
  reason?: WorkerUnavailableReason;
}

/**
 * 지원인력이 그 시각에 근무 가능한가.
 * 월별 근무 불가(구체적)를 먼저 보고, 통과하면 상시 요일 가용성을 본다.
 */
export function isWorkerAvailable(
  workerId: string,
  date: string,
  startTime: string,
  endTime: string,
  isOvernightEnd: boolean,
  month: MonthAvailability | undefined,
  weekly: WeeklyWindows | undefined,
): AvailabilityCheck {
  const segments = splitAtMidnight(date, startTime, endTime, isOvernightEnd);
  const blocks = month?.byWorker?.[workerId] ?? [];

  for (const segment of segments) {
    for (const block of blocks) {
      const hit = blockHitsSegment(block, segment);
      if (hit) return { ok: false, reason: hit };
    }
  }

  if (!fitsWeeklyWindows(weekly, date, startTime, endTime, isOvernightEnd)) {
    return { ok: false, reason: "outside-weekly" };
  }
  return { ok: true };
}

/** 근무 창의 근무 불가 알림이 보이는 것 — 저장 판정이 아니다(저장은 막지 않는다, 설계 D4-07 다음 작업). */
export interface WorkerAvailabilityConflict {
  /** 근무 조각과 겹치는 근무 불가(종일 포함) — 날짜·시각순. 자정 넘김이면 다음 날 것도 들어간다. */
  blocks: UnavailableBlock[];
  /** 상시 근무 가능 시간대 밖인가 — 미설정(키 없음)이면 늘 false. */
  outsideWeekly: boolean;
}

/**
 * 그 인력의 근무 불가 블록(근무가 걸친 달들의 것을 합쳐 넘긴다)과 상시 시간대로 근무와 겹치는 것을 모두 찾는다.
 * `isWorkerAvailable`은 첫 이유 하나만 내므로 알림에 사유를 모두 보이려고 따로 둔다 — 겹침 판정은 같은 `blockHitsSegment`다.
 */
export function findWorkerAvailabilityConflict(
  blocks: readonly UnavailableBlock[],
  weekly: WeeklyWindows | undefined,
  date: string,
  startTime: string,
  endTime: string,
  isOvernightEnd: boolean,
): WorkerAvailabilityConflict | null {
  const segments = splitAtMidnight(date, startTime, endTime, isOvernightEnd);
  const hits = blocks.filter((block) => segments.some((segment) => blockHitsSegment(block, segment) !== null));
  const outsideWeekly = !fitsWeeklyWindows(weekly, date, startTime, endTime, isOvernightEnd);
  if (hits.length === 0 && !outsideWeekly) return null;
  return { blocks: sortBlocks(hits), outsideWeekly };
}

/** 대상자가 그 시각에 이용 가능한가. 미설정 대상자는 항상 통과한다. */
export function isClientAvailable(
  client: Pick<Client, "availableWindows">,
  date: string,
  startTime: string,
  endTime: string,
  isOvernightEnd: boolean,
): boolean {
  return fitsWeeklyWindows(client.availableWindows, date, startTime, endTime, isOvernightEnd);
}

// ── 입력 검증 ────────────────────────────────────────────────────────────────
// 대상자 문서(clientMutation)와 인력 가용성 라우트가 **같은 함수**를 쓴다.
// 두 벌로 두면 한쪽만 느슨해져 못 쓰는 값이 들어온다.

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export interface WeeklyWindowIssue {
  dayOfWeek: number;
  kind: "reversed" | "overlap" | "too-many";
}

/**
 * 편집 중인 값의 문제를 **모아서** 돌려준다(throw하지 않는다).
 * 화면은 저장 전에 어느 요일이 왜 잘못됐는지 짚어줘야 한다 — 서버의 단일 에러 코드로는
 * 7요일 × 6구간 중 어디가 문제인지 알 수 없다. 판정 규칙은 normalizeWeeklyWindows와 같다.
 */
export function findWeeklyWindowIssues(windows: WeeklyWindows | undefined): WeeklyWindowIssue[] {
  if (windows === undefined) return [];
  const issues: WeeklyWindowIssue[] = [];

  for (const [key, list] of Object.entries(windows)) {
    const dayOfWeek = Number(key);
    if (!list || list.length === 0) continue;
    if (list.length > MAX_WINDOWS_PER_DAY) issues.push({ dayOfWeek, kind: "too-many" });

    if (list.some((w) => !isValidTimeString(w.startTime) || !isValidTimeString(w.endTime)
      || toMinutes(w.startTime) >= toMinutes(w.endTime))) {
      issues.push({ dayOfWeek, kind: "reversed" });
      continue; // 시각 자체가 잘못이면 겹침 판정은 의미가 없다
    }

    const sorted = [...list].sort((a, b) => toMinutes(a.startTime) - toMinutes(b.startTime));
    if (sorted.some((w, i) => i > 0 && toMinutes(w.startTime) < toMinutes(sorted[i - 1].endTime))) {
      issues.push({ dayOfWeek, kind: "overlap" });
    }
  }
  return issues.sort((a, b) => a.dayOfWeek - b.dayOfWeek);
}

/** 검증하며 정규화한 WeeklyWindows를 돌려준다. 형식이 어긋나면 throw. */
export function normalizeWeeklyWindows(value: unknown, errorCode: ApiErrorCode): WeeklyWindows {
  if (!isPlainObject(value)) throw new Error(errorCode);
  const result: WeeklyWindows = {};

  for (const [key, raw] of Object.entries(value)) {
    const dow = Number(key);
    if (!Number.isInteger(dow) || dow < 0 || dow > 6) throw new Error(errorCode);
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_WINDOWS_PER_DAY) {
      throw new Error(errorCode);
    }

    const windows: TimeWindow[] = raw.map((item) => {
      if (!isPlainObject(item)) throw new Error(errorCode);
      const { startTime, endTime } = item;
      if (!isValidTimeString(startTime) || !isValidTimeString(endTime)) throw new Error(errorCode);
      if (toMinutes(startTime) >= toMinutes(endTime)) throw new Error(errorCode);
      return { startTime, endTime };
    });

    // 같은 요일 안에서 구간이 겹치면 거부한다 — 겹친 입력은 사용자의 실수이고,
    // 그대로 두면 화면에 두 번 그려진다.
    const sorted = [...windows].sort((a, b) => toMinutes(a.startTime) - toMinutes(b.startTime));
    for (let i = 1; i < sorted.length; i += 1) {
      if (toMinutes(sorted[i].startTime) < toMinutes(sorted[i - 1].endTime)) throw new Error(errorCode);
    }
    result[dow] = sorted;
  }
  return result;
}

/** 사유가 상한(`MAX_UNAVAILABLE_REASON_LENGTH`)을 넘는 블록 — 저장하면 서버가 거부하므로 화면이 먼저 알린다. */
export function findLongReasonBlocks(blocks: readonly UnavailableBlock[]): UnavailableBlock[] {
  return blocks.filter((block) => (block.reason?.trim().length ?? 0) > MAX_UNAVAILABLE_REASON_LENGTH);
}

/** 검증하며 정규화한 근무 불가 목록을 돌려준다. 형식이 어긋나거나 사유가 상한을 넘으면 throw. */
export function normalizeUnavailableBlocks(
  value: unknown,
  monthKey: string,
  errorCode: ApiErrorCode,
): UnavailableBlock[] {
  if (!Array.isArray(value) || value.length > MAX_UNAVAILABLE_BLOCKS_PER_MONTH) {
    throw new Error(errorCode);
  }

  return value.map((item) => {
    if (!isPlainObject(item)) throw new Error(errorCode);
    const { date, startTime, endTime, reason } = item;
    if (!isValidDateString(date) || !date.startsWith(`${monthKey}-`)) throw new Error(errorCode);

    const hasStart = startTime !== undefined;
    const hasEnd = endTime !== undefined;
    if (hasStart !== hasEnd) throw new Error(errorCode);
    if (hasStart) {
      if (!isValidTimeString(startTime) || !isValidTimeString(endTime)) throw new Error(errorCode);
      if (toMinutes(startTime as string) >= toMinutes(endTime as string)) throw new Error(errorCode);
    }
    if (reason !== undefined && (typeof reason !== "string" || reason.trim().length > MAX_UNAVAILABLE_REASON_LENGTH)) {
      throw new Error(errorCode);
    }

    return {
      date,
      ...(hasStart && { startTime: startTime as string, endTime: endTime as string }),
      ...(typeof reason === "string" && reason.trim() !== "" && { reason: reason.trim() }),
    };
  });
}
