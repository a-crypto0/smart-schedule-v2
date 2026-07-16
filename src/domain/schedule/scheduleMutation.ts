import type { Client, Schedule } from "@/types";
import { getHoursForYearPrefix } from "@/domain/schedule/monthlyAttribution";

export const MAX_SCHEDULE_BATCH_SIZE = 200;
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

function shiftDate(date: string, amount: number): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + amount)).toISOString().slice(0, 10);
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
