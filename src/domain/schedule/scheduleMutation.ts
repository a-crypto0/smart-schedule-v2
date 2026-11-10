import type { Client, Schedule } from "@/types";
import { getHoursForYearPrefix } from "@/domain/schedule/monthlyAttribution";
import { occupiedDates, shiftDate } from "@/domain/shared/dateHelpers";

// Firestore 트랜잭션 커밋 상한(500 writes)에서 역산한 값.
// 항목 1건당 schedules.set + auditLogs.set = 2 writes가 기본이고, 여기에 형제 가산
// 재배분(건당 2) · 날짜 락 삭제(최대 46) · 캐시 버전 증가(최대 3)가 더해진다.
// 200이면 기본만으로 400이라 형제가 25건만 넘어도 상한을 넘겨 트랜잭션 전체가
// INVALID_ARGUMENT로 실패하고, 매핑되지 않은 500으로 나갔다.
export const MAX_SCHEDULE_BATCH_SIZE = 150;

/** 커밋 직전 쓰기 수 상한 — 500에서 재시도·여유분을 뺀 보수적 값. */
export const MAX_SCHEDULE_TRANSACTION_WRITES = 480;

/**
 * 트랜잭션이 Firestore 쓰기 상한을 넘기 전에 막는다.
 * 형제 재배분 건수는 사전에 알 수 없으므로 배치 크기 제한만으로는 부족하다.
 * 넘으면 불투명한 500 대신 사용자가 이해할 수 있는 409로 나간다.
 */
export function assertScheduleTransactionWrites(writeCount: number): void {
  if (writeCount > MAX_SCHEDULE_TRANSACTION_WRITES) {
    throw new Error("schedule-batch-writes-exceeded");
  }
}
export const MAX_SCHEDULE_BATCH_SPAN_DAYS = 45;
export const SCHEDULE_MUTATION_RATE_LIMIT_WINDOW_MS = 60_000;
export const SCHEDULE_MUTATION_RATE_LIMIT_MAX_ATTEMPTS = 30;

export interface ScheduleBatchDateItem {
  date: string;
  isOvernightEnd?: boolean;
}

export interface ScheduleMutationRateLimitState {
  windowStartAt?: unknown;
  attempts?: unknown;
}

export interface ScheduleMutationRateLimitNextState {
  windowStartAt: string;
  attempts: number;
}

export function isValidDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.toISOString().slice(0, 10) === value;
}

export function isValidTimeString(value: string): boolean {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/** 익일 종료 플래그와 시각 방향이 일치하는지 확인한다. 같은 시각의 24시간 근무는 허용하지 않는다. */
export function isConsistentTimeRange(
  startTime: string,
  endTime: string,
  isOvernightEnd: boolean,
): boolean {
  return isOvernightEnd ? startTime > endTime : startTime < endTime;
}

export function isValidFirestoreDocumentId(value: string): boolean {
  return value.length > 0 && !value.includes("/") && !/^__.*__$/.test(value);
}

/** 사람·대상자 id의 길이 상한 — Firebase Auth uid 상한(128자)이고, 자동 id(20자)도 그 안이다. */
export const MAX_ENTITY_ID_LENGTH = 128;

/**
 * 조회 쿼리로 받은 사람·대상자 id가 쓸 만한가. 문서 id 규칙(`/` 없음·`__x__` 아님·`.`/`..` 아님)에
 * 길이 상한을 더한다. 이 id는 캐시·버전 문서 id에 그대로 들어가므로(`workerMonth-{id}-…`),
 * 거르지 않으면 `a/b/c`가 하위 경로 문서를 만들고 `a/b`·2000자는 SDK 원문 500이 됐다(B5-006).
 */
export function isValidEntityId(value: string): boolean {
  return value.length <= MAX_ENTITY_ID_LENGTH && value !== "." && value !== ".." && isValidFirestoreDocumentId(value);
}

function diffDaysInclusive(from: string, to: string): number {
  const [fromYear, fromMonth, fromDay] = from.split("-").map(Number);
  const [toYear, toMonth, toDay] = to.split("-").map(Number);
  const fromMs = Date.UTC(fromYear, fromMonth - 1, fromDay);
  const toMs = Date.UTC(toYear, toMonth - 1, toDay);
  return Math.floor((toMs - fromMs) / 86_400_000) + 1;
}

export function assertScheduleBatchSize(size: number): void {
  if (size < 1 || size > MAX_SCHEDULE_BATCH_SIZE) {
    throw new Error("invalid-schedule-batch-size");
  }
}

export function assertScheduleBatchDateSpan(items: ScheduleBatchDateItem[]): void {
  const dates = items.flatMap((item) => (
    item.isOvernightEnd ? [item.date, shiftDate(item.date, 1)] : [item.date]
  ));
  if (dates.length === 0) return;
  const sorted = dates.sort();
  const spanDays = diffDaysInclusive(sorted[0], sorted.at(-1)!);
  if (spanDays > MAX_SCHEDULE_BATCH_SPAN_DAYS) {
    throw new Error("invalid-schedule-batch-span");
  }
}

export function consumeScheduleMutationRateLimit(
  state: ScheduleMutationRateLimitState | undefined,
  nowIso: string,
  options?: { maxAttempts?: number; windowMs?: number },
): ScheduleMutationRateLimitNextState {
  const maxAttempts = options?.maxAttempts ?? SCHEDULE_MUTATION_RATE_LIMIT_MAX_ATTEMPTS;
  const windowMs = options?.windowMs ?? SCHEDULE_MUTATION_RATE_LIMIT_WINDOW_MS;
  const nowMs = Date.parse(nowIso);
  const windowStartAt = typeof state?.windowStartAt === "string" ? state.windowStartAt : undefined;
  const windowStartMs = windowStartAt ? Date.parse(windowStartAt) : Number.NaN;
  const attempts = typeof state?.attempts === "number" && Number.isFinite(state.attempts)
    ? state.attempts
    : 0;

  if (!Number.isFinite(nowMs) || !windowStartAt || !Number.isFinite(windowStartMs) || nowMs - windowStartMs >= windowMs) {
    return { windowStartAt: nowIso, attempts: 1 };
  }
  if (attempts >= maxAttempts) {
    throw new Error("schedule-rate-limit-exceeded");
  }
  return { windowStartAt, attempts: attempts + 1 };
}

export function getScheduleMutationErrorStatus(message: string): number {
  if (message === "missing-token" || message === "invalid-token") return 401;
  if (
    message === "editor-required" ||
    message === "active-user-required" ||
    message === "must-change-password" ||
    message === "unassigned-client"
  ) return 403;
  if (message === "schedule-rate-limit-exceeded") return 429;
  if (message.startsWith("invalid-") || message.endsWith("-not-found")) return 400;
  if (message.endsWith("-exceeded") || message === "schedule-overlap" || message === "inactive-client") return 409;
  return 500;
}

export function isSchedulableClient(client: Client | undefined): client is Client {
  return client?.isActive === true;
}

export function resolveCareCoachAnnualLimit(client: { 돌봄코치AnnualLimit?: unknown }): number {
  const limit = client.돌봄코치AnnualLimit;
  if (limit === undefined) return 240;
  if (typeof limit !== "number" || !Number.isFinite(limit) || limit < 0) {
    throw new Error("invalid-client-limit");
  }
  return limit;
}

/**
 * 근무 변경이 직렬화돼야 하는 락 문서 id.
 *
 * 같은 날짜(자정 넘김이면 익일까지)를 만지는 변경끼리, 그리고 돌봄코치는 연간 한도를 공유하는
 * (연도·대상자)끼리 직렬화한다. 저장(POST)은 저장할 항목과 기존 문서를 모두 넣어 호출하고
 * (수정으로 날짜가 바뀌면 양쪽 날짜를 잠가야 한다), 삭제(DELETE)는 삭제 대상만 넣는다.
 */
export function collectScheduleLockIds(
  schedules: Array<Pick<Schedule, "date" | "isOvernightEnd" | "service" | "clientId">>,
): string[] {
  const lockIds = new Set<string>();
  for (const schedule of schedules) {
    occupiedDates(schedule).forEach((date) => lockIds.add(`date-${date}`));
    if (schedule.service === "돌봄코치") {
      scheduleAttributedYears(schedule).forEach((year) => lockIds.add(`annual-${year}-${schedule.clientId}`));
    }
  }
  return [...lockIds];
}

type CareCoachAnnualSchedule = Pick<
  Schedule,
  "clientId" | "service" | "date" | "startTime" | "endTime" | "isOvernightEnd" | "hours"
>;

export function scheduleAttributedYears(
  schedule: Pick<Schedule, "date" | "isOvernightEnd">,
): string[] {
  const years = new Set([schedule.date.slice(0, 4)]);
  if (schedule.isOvernightEnd) years.add(shiftDate(schedule.date, 1).slice(0, 4));
  return [...years];
}

export function calcCareCoachUsedHoursForYear(
  clientId: string,
  year: string,
  schedules: CareCoachAnnualSchedule[],
): number {
  const yearPrefix = `${year}-`;
  return schedules
    .filter((schedule) => schedule.clientId === clientId && schedule.service === "돌봄코치")
    .reduce((sum, schedule) => sum + getHoursForYearPrefix(schedule, yearPrefix), 0);
}
