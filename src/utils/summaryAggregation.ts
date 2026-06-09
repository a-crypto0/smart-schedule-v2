import type { Schedule } from "@/types";

export function groupSchedulesByClient(schedules: Schedule[]): Map<string, Schedule[]> {
  const grouped = new Map<string, Schedule[]>();
  schedules.forEach((schedule) => {
    const existing = grouped.get(schedule.clientId);
    if (existing) {
      existing.push(schedule);
    } else {
      grouped.set(schedule.clientId, [schedule]);
    }
  });
  return grouped;
}

export function getSchedulesForClient(grouped: Map<string, Schedule[]>, clientId: string): Schedule[] {
  return grouped.get(clientId) ?? [];
}
