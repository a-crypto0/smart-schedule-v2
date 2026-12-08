// src/domain/schedule/summaryAggregation.test.ts
import { describe, expect, it } from "vitest";
import { aggregateWorkerByService, aggregateWorkerSchedules, getSchedulesForClient, groupSchedulesByClient } from "@/domain/schedule/summaryAggregation";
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

describe("aggregateWorkerSchedules", () => {
  it("groups a worker's schedules by client and service with bonus and totals", () => {
    const schedules: Schedule[] = [
      { ...scheduleBase, id: "a", clientId: "c1", clientName: "갑", service: "활동지원", hours: 3, bonusHours: 1 },
      { ...scheduleBase, id: "b", clientId: "c1", clientName: "갑", service: "활동지원", hours: 2 },
      { ...scheduleBase, id: "c", clientId: "c1", clientName: "갑", service: "주간활동", hours: 4 },
      { ...scheduleBase, id: "d", clientId: "c2", clientName: "을", service: "활동지원", hours: 5, bonusHours: 0.5 },
    ];

    const result = aggregateWorkerSchedules(schedules, "worker-1");

    // 총합: 실근무 14h + 가산 1.5h = 15.5h, 4건
    expect(result.totalHours).toBe(14);
    expect(result.totalBonus).toBe(1.5);
    expect(result.total).toBe(15.5);
    expect(result.totalCount).toBe(4);

    // 대상자는 총시간 내림차순: 갑(10) > 을(5.5)
    expect(result.clients.map((c) => c.clientId)).toEqual(["c1", "c2"]);
    const gap = result.clients[0];
    expect(gap.hours).toBe(9);
    expect(gap.bonus).toBe(1);
    expect(gap.total).toBe(10);
    expect(gap.count).toBe(3);
    // 서비스도 총시간 내림차순: 활동지원(6) > 주간활동(4)
    expect(gap.byService.map((s) => s.service)).toEqual(["활동지원", "주간활동"]);
    expect(gap.byService[0]).toEqual({ service: "활동지원", hours: 5, bonus: 1 });
  });

  it("excludes other workers and public-holiday auto sessions", () => {
    const schedules: Schedule[] = [
      { ...scheduleBase, id: "mine", workerId: "worker-1", hours: 3 },
      { ...scheduleBase, id: "other", workerId: "worker-2", hours: 9 },
      { ...scheduleBase, id: "holiday", workerId: "worker-1", service: "시니어", hours: 0, isPublicHolidaySession: true },
    ];

    const result = aggregateWorkerSchedules(schedules, "worker-1");

    expect(result.totalCount).toBe(1);
    expect(result.totalHours).toBe(3);
    expect(result.clients).toHaveLength(1);
  });

  it("returns empty summary when the worker has no schedules", () => {
    const result = aggregateWorkerSchedules([], "worker-1");
    expect(result).toEqual({ clients: [], totalHours: 0, totalBonus: 0, total: 0, totalCount: 0 });
  });
});

describe("aggregateWorkerByService", () => {
  it("merges the same service across clients and sorts by total desc", () => {
    const schedules: Schedule[] = [
      { ...scheduleBase, id: "a", clientId: "c1", service: "활동지원", hours: 5, bonusHours: 1 },
      { ...scheduleBase, id: "b", clientId: "c2", service: "활동지원", hours: 4 },
      { ...scheduleBase, id: "c", clientId: "c2", service: "방문요양", hours: 2, bonusHours: 0.5 },
    ];

    const byService = aggregateWorkerByService(aggregateWorkerSchedules(schedules, "worker-1"));

    // 활동지원은 두 대상자에 걸쳐 있어도 한 줄로 합쳐진다(9h + 가산 1h)
    expect(byService).toEqual([
      { service: "활동지원", hours: 9, bonus: 1, total: 10 },
      { service: "방문요양", hours: 2, bonus: 0.5, total: 2.5 },
    ]);
  });

  it("returns an empty list for a summary with no schedules", () => {
    expect(aggregateWorkerByService(aggregateWorkerSchedules([], "worker-1"))).toEqual([]);
  });
});
