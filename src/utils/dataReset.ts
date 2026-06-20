import { COLLECTIONS } from "@/constants";

export const RESET_COLLECTIONS = [
  COLLECTIONS.SCHEDULES,
  COLLECTIONS.TODOS,
  COLLECTIONS.HOUSE_COACH_SHIFTS,
  COLLECTIONS.CLIENTS,
  COLLECTIONS.PATTERNS,
  COLLECTIONS.HOLIDAYS,
  COLLECTIONS.UNIT_PRICES,
  COLLECTIONS.STAFF_ATTENDANCE,
  "scheduleMutationLocks",
  "scheduleMutationRateLimits",
  "reportCaches",
  "reportSources",
] as const;

export function chunkDocumentIds(ids: string[], size = 500): string[][] {
  const chunks: string[][] = [];
  for (let index = 0; index < ids.length; index += size) {
    chunks.push(ids.slice(index, index + size));
  }
  return chunks;
}
