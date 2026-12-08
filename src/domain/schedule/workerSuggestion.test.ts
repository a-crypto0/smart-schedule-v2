// src/domain/schedule/workerSuggestion.test.ts
import { describe, expect, it } from "vitest";
import { suggestWorkers } from "@/domain/schedule/workerSuggestion";
import type { Schedule, Worker } from "@/types";

function worker(id: string, name: string): Worker {
  return { id, name, role: "worker", isActive: true, createdAt: "2026-01-01T00:00:00.000Z" };
}

function schedule(partial: Partial<Schedule>): Schedule {
  return {
    id: partial.id ?? `s-${Math.random()}`,
    date: partial.date ?? "2026-06-10",
    clientId: partial.clientId ?? "client-1",
    clientName: partial.clientName ?? "대상자",
    service: partial.service ?? "활동지원",
    workerId: partial.workerId ?? "w1",
    workerName: partial.workerName ?? "인력",
    startTime: partial.startTime ?? "09:00",
    endTime: partial.endTime ?? "12:00",
    hours: partial.hours ?? 3,
    bonusHours: partial.bonusHours,
    isOvernightEnd: partial.isOvernightEnd,
    note: partial.note ?? "",
    createdBy: "admin",
    updatedBy: "admin",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

const target = {
  date: "2026-06-10",
  startTime: "13:00",
  endTime: "15:00",
  isOvernightEnd: false,
  clientId: "client-1",
  service: "활동지원",
};

describe("suggestWorkers", () => {
  it("ranks available workers ahead of conflicting ones", () => {
    const candidates = [worker("w1", "가가"), worker("w2", "나나")];
    // w1은 13:00~15:00에 이미 다른 근무 → 충돌
    const daySchedules = [
      schedule({ workerId: "w1", startTime: "13:00", endTime: "16:00", clientId: "client-9" }),
    ];

    const result = suggestWorkers(candidates, daySchedules, target);

    expect(result[0].worker.id).toBe("w2");
    expect(result[0].available).toBe(true);
    expect(result[1].worker.id).toBe("w1");
    expect(result[1].available).toBe(false);
  });

  it("prefers the worker with the lighter daily load among available workers", () => {
    const candidates = [worker("w1", "가가"), worker("w2", "나나")];
    // 둘 다 13~15시는 비어있지만 w1이 오전에 6시간 배정됨
    const daySchedules = [
      schedule({ workerId: "w1", startTime: "06:00", endTime: "12:00", hours: 6, clientId: "client-2" }),
      schedule({ workerId: "w2", startTime: "06:00", endTime: "08:00", hours: 2, clientId: "client-3" }),
    ];

    const result = suggestWorkers(candidates, daySchedules, target);

    expect(result.map((r) => r.worker.id)).toEqual(["w2", "w1"]);
    expect(result[0].dailyHours).toBe(2);
    expect(result[1].dailyHours).toBe(6);
  });

  it("excludes the edited schedule from conflict and load calculations", () => {
    const candidates = [worker("w1", "가가")];
    const daySchedules = [
      schedule({ id: "editing", workerId: "w1", startTime: "13:00", endTime: "15:00", hours: 2 }),
    ];

    const result = suggestWorkers(candidates, daySchedules, {
      ...target,
      excludeScheduleId: "editing",
    });

    expect(result[0].available).toBe(true);
    expect(result[0].dailyHours).toBe(0);
  });

  it("falls back to name order when availability and load are equal", () => {
    const candidates = [worker("w2", "나나"), worker("w1", "가가")];
    const result = suggestWorkers(candidates, [], target);
    expect(result.map((r) => r.worker.name)).toEqual(["가가", "나나"]);
  });
});
