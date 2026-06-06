import { describe, expect, it } from "vitest";
import { getSchedulesForClient, groupSchedulesByClient } from "./summaryAggregation";
import type { Schedule } from "@/types";

const scheduleBase = {
  id: "schedule-1",
  date: "2026-06-05",
  clientId: "client-1",
  clientName: "Client 1",
  service: "활동지원",
  workerId: "worker-1",
  workerName: "Worker 1",
  startTime: "09:00",
  endTime: "12:00",
  hours: 3,
  note: "",
  createdBy: "admin-1",
  updatedBy: "admin-1",
  createdAt: "2026-06-05T00:00:00.000Z",
  updatedAt: "2026-06-05T00:00:00.000Z",
} satisfies Schedule;

describe("summary aggregation helpers", () => {
  it("groups schedules by client without mutating schedule order", () => {
    const schedules: Schedule[] = [
      scheduleBase,
      { ...scheduleBase, id: "schedule-2", clientId: "client-2" },
      { ...scheduleBase, id: "schedule-3", clientId: "client-1" },
    ];

    const grouped = groupSchedulesByClient(schedules);

    expect(getSchedulesForClient(grouped, "client-1").map((schedule) => schedule.id)).toEqual(["schedule-1", "schedule-3"]);
    expect(getSchedulesForClient(grouped, "client-2").map((schedule) => schedule.id)).toEqual(["schedule-2"]);
    expect(getSchedulesForClient(grouped, "missing")).toEqual([]);
    expect(schedules.map((schedule) => schedule.id)).toEqual(["schedule-1", "schedule-2", "schedule-3"]);
  });
});
