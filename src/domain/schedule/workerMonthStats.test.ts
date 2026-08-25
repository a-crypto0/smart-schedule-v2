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
      {
        id: "w1", name: "김", total: 6,
        byService: { 활동지원: 4, 자부담: 2 },
        countByService: { 활동지원: 1, 자부담: 1 },
        memo: undefined,
      },
      {
        id: "w2", name: "이", total: 1,
        byService: { 활동지원: 1 },
        countByService: { 활동지원: 1 },
        memo: undefined,
      },
    ]);
  });

  it("counts schedules per service so 요양급여 방문 횟수가 읽힌다", () => {
    // 방문요양은 방문당 청구라 시간만으로는 몇 번 갔는지 알 수 없다.
    // 예전에는 이 숫자를 바우처 표 라벨에 붙였는데 좁은 패널에서 서비스명이 잘렸다.
    const stats = buildWorkerMonthStats(
      [
        schedule({ id: "a", service: "방문요양", hours: 1.5 }),
        schedule({ id: "b", service: "방문요양", date: "2026-08-11", hours: 1.5 }),
        schedule({ id: "c", service: "방문요양", date: "2026-08-12", hours: 1.5 }),
        schedule({ id: "d", service: "활동지원", date: "2026-08-13", hours: 3 }),
      ],
      new Map(),
    );

    expect(stats[0].countByService).toEqual({ 방문요양: 3, 활동지원: 1 });
  });

  it("does not count the 시니어 holiday auto-count row", () => {
    const stats = buildWorkerMonthStats(
      [
        schedule({ id: "real", service: "시니어", hours: 3 }),
        schedule({ id: "auto", service: "시니어", date: "2026-08-15", hours: 3, isPublicHolidaySession: true }),
      ],
      new Map(),
    );

    expect(stats[0].countByService).toEqual({ 시니어: 1 });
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
