// src/domain/schedule/calendarFilter.test.ts
// 달력 "화면 필터" 3축(대상자·지원인력·서비스) 술어 — 화면 목록(filteredSchedules → 인쇄·CSV)·이달 삭제·지난달 복사가
// 같은 술어를 쓴다(A5-007). 아래 `CONSUMERS`는 세 곳이 각자 적던 식을 옮기기 전 모습 그대로 옮긴 것이다 —
// 무작위(시드 고정) 근무·필터에서 셋이 같고 정본(`matchesCalendarFilter`)과도 같음을 고정한다.
// 시나리오 복제는 대상자 축만 본다(반영이 대상자-월 전체를 대체하므로 — 의도된 예외라 여기 넣지 않는다).
import { describe, expect, it } from "vitest";
import { matchesCalendarFilter } from "@/domain/schedule/calendarFilter";
import type { Schedule } from "@/types";

/** 시드 고정 난수(mulberry32). */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CLIENTS = ["c1", "c2", "c3", "c4"];
const WORKERS = ["w1", "w2", "w3"];
const SERVICES = ["활동지원", "자부담", "방문요양", "돌봄코치"];

const subset = (random: () => number, items: string[]) => items.filter(() => random() < 0.4);

interface Filter { selectedClientIds: string[]; filterWorkers: string[]; filterServices: string[] }

const CONSUMERS: Record<string, (schedules: Schedule[], f: Filter) => Schedule[]> = {
  // useCalendarViewModel.filteredSchedules — 대상자를 하나라도 고른 경우(빈 선택은 지원인력 본인 화면만 따로 처리).
  viewModel: (schedules, { selectedClientIds, filterWorkers, filterServices }) => {
    const byService = (s: Schedule) => filterServices.length === 0 || filterServices.includes(s.service);
    return schedules
      .filter((s) => filterWorkers.length === 0 || filterWorkers.includes(s.workerId))
      .filter((s) => selectedClientIds.includes(s.clientId))
      .filter(byService);
  },
  // useMonthDelete.targetSchedules
  monthDelete: (schedules, { selectedClientIds, filterWorkers, filterServices }) => schedules
    .filter((s) => selectedClientIds.includes(s.clientId))
    .filter((s) => filterWorkers.length === 0 || filterWorkers.includes(s.workerId))
    .filter((s) => filterServices.length === 0 || filterServices.includes(s.service)),
  // MonthCopyPanel.filteredSource
  monthCopy: (schedules, { selectedClientIds, filterWorkers, filterServices }) => schedules
    .filter((s) => selectedClientIds.includes(s.clientId))
    .filter((s) => filterWorkers.length === 0 || filterWorkers.includes(s.workerId))
    .filter((s) => filterServices.length === 0 || filterServices.includes(s.service)),
};

describe("matchesCalendarFilter — 화면 필터 3축 (A5-007)", () => {
  it("화면 목록·이달 삭제·지난달 복사가 같은 근무를 고르고 정본과 같다 — 무작위 2,000회", () => {
    const random = seeded(5);
    for (let round = 0; round < 2_000; round += 1) {
      const schedules = Array.from({ length: 12 }, (_, i) => ({
        id: `s${i}`,
        clientId: CLIENTS[Math.floor(random() * CLIENTS.length)],
        workerId: WORKERS[Math.floor(random() * WORKERS.length)],
        service: SERVICES[Math.floor(random() * SERVICES.length)],
      })) as Schedule[];
      const filter: Filter = {
        selectedClientIds: subset(random, CLIENTS),
        filterWorkers: subset(random, WORKERS),
        filterServices: subset(random, SERVICES),
      };
      const expected = CONSUMERS.viewModel(schedules, filter).map((s) => s.id);
      expect(CONSUMERS.monthDelete(schedules, filter).map((s) => s.id)).toEqual(expected);
      expect(CONSUMERS.monthCopy(schedules, filter).map((s) => s.id)).toEqual(expected);
      const canonical = schedules.filter((s) => matchesCalendarFilter(s, {
        clientIds: filter.selectedClientIds, workerIds: filter.filterWorkers, services: filter.filterServices,
      }));
      expect(canonical.map((s) => s.id)).toEqual(expected);
    }
  });

  it("빈 인력·서비스 필터는 '전체', 빈 대상자 선택은 '없음'이다", () => {
    const schedule = { clientId: "c1", workerId: "w1", service: "활동지원" };
    expect(matchesCalendarFilter(schedule, { clientIds: ["c1"], workerIds: [], services: [] })).toBe(true);
    expect(matchesCalendarFilter(schedule, { clientIds: [], workerIds: [], services: [] })).toBe(false);
    expect(matchesCalendarFilter(schedule, { clientIds: ["c1"], workerIds: ["w2"], services: [] })).toBe(false);
    expect(matchesCalendarFilter(schedule, { clientIds: ["c1"], workerIds: [], services: ["자부담"] })).toBe(false);
  });
});
