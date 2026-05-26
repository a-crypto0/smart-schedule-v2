import type { Client, Schedule } from "@/types";

export function isValidDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.toISOString().slice(0, 10) === value;
}

export function isValidTimeString(value: string): boolean {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function isValidFirestoreDocumentId(value: string): boolean {
  return value.length > 0 && !value.includes("/") && !/^__.*__$/.test(value);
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

export function calcCareCoachUsedHours(
  clientId: string,
  schedules: Array<Pick<Schedule, "clientId" | "service" | "hours">>,
): number {
  return schedules
    .filter((schedule) => schedule.clientId === clientId && schedule.service === "돌봄코치")
    .reduce((sum, schedule) => sum + (schedule.hours ?? 0), 0);
}
