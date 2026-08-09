// src/domain/schedule/workerMonthStats.test.ts
import { describe, expect, it } from "vitest";
import { buildWorkerMonthStats } from "@/domain/schedule/workerMonthStats";
import type { Schedule } from "@/types";

const schedule = (over: Partial<Schedule> = {}): Schedule => ({
  id: "s-1",
  date: "2026-08-10",
  clientId: "client-1",
  clientName: "대상자 1",
  service: "활동지원",
  workerId: "worker-1",
  workerName: "인력 1",
  startTime: "09:00",
  endTime: "12:00",
  hours: 3,
  note: "",
  createdBy: "admin-1",
  updatedBy: "admin-1",
  createdAt: "2026-08-10T00:00:00.000Z",
  updatedAt: "2026-08-10T00:00:00.000Z",
  ...over,
});

describe("buildWorkerMonthStats", () => {
  it("sums worked and bonus hours per service, sorted by total desc", () => {
    const stats = buildWorkerMonthStats(
      [
        schedule({ id: "a", workerId: "w1", workerName: "김", hours: 3, bonusHours: 1 }),
        schedule({ id: "b", workerId: "w1", workerName: "김", service: "자부담", hours: 2 }),
        schedule({ id: "c", workerId: "w2", workerName: "이", hours: 1 }),
      ],
      new Map(),
    );

    expect(stats).toEqual([
      { id: "w1", name: "김", total: 6, byService: { 활동지원: 4, 자부담: 2 }, memo: undefined },
      { id: "w2", name: "이", total: 1, byService: { 활동지원: 1 }, memo: undefined },
    ]);
  });

  it("keeps same-named workers apart by id", () => {
    // 동명이인이 한 줄로 합쳐지면 실적이 뒤섞인다 — 집계 키는 이름이 아니라 workerId다.
    const stats = buildWorkerMonthStats(
      [
        schedule({ id: "a", workerId: "w1", workerName: "김철수", hours: 3 }),
        schedule({ id: "b", workerId: "w2", workerName: "김철수", hours: 2 }),
      ],
      new Map(),
    );

    expect(stats.map((s) => [s.id, s.total])).toEqual([["w1", 3], ["w2", 2]]);
  });

  it("excludes the 시니어 holiday auto-count row (실근무가 아님)", () => {
    const stats = buildWorkerMonthStats(
      [
        schedule({ id: "real", hours: 3 }),
        schedule({ id: "auto", service: "시니어", hours: 3, isPublicHolidaySession: true }),
      ],
      new Map(),
    );

    expect(stats).toHaveLength(1);
    expect(stats[0].total).toBe(3);
  });

  it("attaches the worker memo when the directory has one", () => {
    const stats = buildWorkerMonthStats(
      [schedule({ workerId: "w1" })],
      new Map([["w1", "오전만 가능"], ["w9", "쓰이지 않는 메모"]]),
    );

    expect(stats[0].memo).toBe("오전만 가능");
  });

  it("returns an empty list when there are no schedules", () => {
    expect(buildWorkerMonthStats([], new Map())).toEqual([]);
  });
});
