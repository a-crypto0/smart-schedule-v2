// src/domain/schedule/scheduleWriteCheck.equivalence.test.ts
// 옮기기 전 라우트 루프(사본)와 `checkScheduleWriteBatch`를 같은 무작위 요청으로 돌려 결과가 같은지 본다(3-2 · B1 3-A).
//
// 아래 `legacyPostLoop`은 `server/routes/schedules.ts` POST의 항목 루프(3904288 시점)를 Firestore만 걷어 내고 그대로 옮긴 것이다 —
// 판정 순서·풀 갱신·연간 풀(고치는 근무는 처음부터 뺌)·`resolveCareCoachAnnualLimit`의 옛 던지기까지. 고치지 않는다.
// 실제 라우트로 같은 판정을 고정한 표·지문은 `server/routes/schedules.saveRules.test.ts`에 있다.
import { describe, expect, it } from "vitest";
import { hasRole } from "@/domain/access/roles";
import { careCoachAnnualOverflowInYear, scheduleAttributedYears } from "@/domain/schedule/careCoachLimit";
import { matchesDailyLimitScope } from "@/domain/schedule/dailyLimit";
import { checkClientOverlap, checkWorkerOverlap, type TimeSlot } from "@/domain/schedule/overlap";
import { checkScheduleWriteBatch } from "@/domain/schedule/scheduleWriteCheck";
import { VACANT_WORKER_NAME, isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import { calcWork, type WorkCalcResult } from "@/domain/schedule/workCalculation";
import { getDailyLimitHours, isDailyLimitHard } from "@/domain/service/serviceRegistry";
import type { Client, Schedule, ScheduleWriteInput, UserRole } from "@/types";

type WorkerDoc = { name: string; role?: UserRole; roles?: UserRole[]; isActive?: boolean } | undefined;

interface World {
  editor: { uid: string; role: "admin" | "staff" };
  items: ScheduleWriteInput[];
  clients: Map<string, Client>;
  workers: Map<string, WorkerDoc>;
  existingById: Map<string, Schedule>;
  scoped: Schedule[];
  coachShiftSlots: TimeSlot[];
  holidaySet: Set<string>;
  annualPlannedSchedules: Map<string, Schedule[]>;
}

/** 저장 문서 모양 — 두 쪽이 같은 것을 쓴다(비교 대상은 판정과 풀 갱신이지 문서 조립이 아니다). */
function plannedDoc(item: ScheduleWriteInput, client: Client, worker: WorkerDoc, result: WorkCalcResult, hasWarning: boolean, id: string): Schedule {
  return {
    id,
    date: item.date, clientId: item.clientId, clientName: client.name, service: item.service, workerId: item.workerId,
    workerName: isVacantWorkerId(item.workerId) ? VACANT_WORKER_NAME : worker!.name,
    startTime: item.startTime, endTime: item.endTime, hours: result.effectiveHours,
    ...(result.bonusHours > 0 && { bonusHours: result.bonusHours }),
    ...(item.isOvernightEnd && { isOvernightEnd: true }),
    ...(client.splitBonusAtMidnight === true && { splitBonusAtMidnight: true }),
    ...(hasWarning && { hasWarning: true }),
    ...(item.pairSupport && { pairSupport: true }),
    note: item.note, createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
  };
}

// ── 옛 라우트 루프(사본 — 고치지 않는다) ─────────────────────────────────────

function legacyResolveCareCoachAnnualLimit(client: { 돌봄코치AnnualLimit?: unknown }): number {
  const limit = client.돌봄코치AnnualLimit;
  if (limit === undefined) return 240;
  if (typeof limit !== "number" || !Number.isFinite(limit) || limit < 0) {
    throw new Error("invalid-client-limit");
  }
  return limit;
}

function legacyPostLoop(world: World): { code: string } | { planned: Schedule[] } {
  const { editor, items, clients, workers, existingById, coachShiftSlots, holidaySet } = world;
  const annualPlannedSchedules = new Map([...world.annualPlannedSchedules].map(([key, pool]) => [key, [...pool]]));
  let plannedSchedules = [...world.scoped];
  let serial = 0;
  try {
    for (const item of items) {
      const existing = item.id ? existingById.get(item.id) : undefined;
      const client = clients.get(item.clientId);
      const worker = workers.get(item.workerId);
      const isVacant = isVacantWorkerId(item.workerId);
      if (!(client?.isActive === true)) throw new Error("inactive-client");
      if (!isVacant) {
        if (!worker || !hasRole(worker, "worker") || !worker.isActive) throw new Error("invalid-assignment");
        if (!client.assignedStaffIds?.includes(item.workerId)) throw new Error("invalid-assignment");
      }
      if (editor.role === "staff") {
        if (!client.assignedStaffIds?.includes(editor.uid)) throw new Error("unassigned-client");
        if (existing && !clients.get(existing.clientId)?.assignedStaffIds?.includes(editor.uid)) {
          throw new Error("unassigned-client");
        }
      }

      plannedSchedules = plannedSchedules.filter((schedule) => schedule.id !== item.id);
      const slot = {
        date: item.date, startTime: item.startTime, endTime: item.endTime, isOvernightEnd: item.isOvernightEnd ?? false,
        workerId: item.workerId, clientId: item.clientId, service: item.service, id: item.id, pairSupport: item.pairSupport === true,
      };
      const slots = plannedSchedules.map((schedule) => ({
        date: schedule.date, startTime: schedule.startTime, endTime: schedule.endTime, isOvernightEnd: schedule.isOvernightEnd ?? false,
        workerId: schedule.workerId, clientId: schedule.clientId, service: schedule.service, id: schedule.id,
        pairSupport: schedule.pairSupport === true,
      }));
      if (!isVacant && checkWorkerOverlap(slot, [...slots, ...coachShiftSlots]).hasOverlap) {
        throw new Error("schedule-overlap");
      }
      const clientOverlap = checkClientOverlap(slot, slots);
      if (clientOverlap.hasOverlap) {
        throw new Error(clientOverlap.reason === "pair-support-full" ? "pair-support-capacity-exceeded" : "schedule-overlap");
      }

      const splitBonusAtMidnight = client.splitBonusAtMidnight === true;
      const result = calcWork({
        date: item.date, startTime: item.startTime, endTime: item.endTime, service: item.service,
        isOvernightEnd: item.isOvernightEnd ?? false, splitBonusAtMidnight,
      }, holidaySet);
      let hasWarning = false;
      const limitHours = getDailyLimitHours(item.service);
      if (limitHours !== undefined && !isVacant) {
        const sameServiceHours = plannedSchedules
          .filter((schedule) => matchesDailyLimitScope(item, schedule))
          .reduce((sum, schedule) => sum + (schedule.hours ?? 0), 0);
        if (sameServiceHours + result.effectiveHours > limitHours) {
          if (isDailyLimitHard(item.service)) throw new Error("daily-limit-exceeded");
          hasWarning = true;
        }
      }
      if (item.service === "돌봄코치") {
        const annualLimit = legacyResolveCareCoachAnnualLimit(client);
        const candidate = {
          clientId: item.clientId, service: item.service, date: item.date, startTime: item.startTime, endTime: item.endTime,
          isOvernightEnd: item.isOvernightEnd ?? false, hours: result.effectiveHours,
        };
        for (const year of scheduleAttributedYears(candidate)) {
          const pool = annualPlannedSchedules.get(`${year}:${item.clientId}`) ?? [];
          if (careCoachAnnualOverflowInYear(candidate, year, pool, annualLimit)) {
            throw new Error("annual-limit-exceeded");
          }
        }
      }

      const plannedSchedule = plannedDoc(item, client, worker, result, hasWarning, item.id ?? `new-${serial++}`);
      plannedSchedules.push(plannedSchedule);
      if (item.service === "돌봄코치") {
        for (const year of scheduleAttributedYears(plannedSchedule)) {
          annualPlannedSchedules.get(`${year}:${item.clientId}`)?.push(plannedSchedule);
        }
      }
    }
  } catch (error) {
    return { code: (error as Error).message };
  }
  return { planned: plannedSchedules };
}

function newPostLoop(world: World): { code: string } | { planned: Schedule[] } {
  let serial = 0;
  const result = checkScheduleWriteBatch(world.items, {
    editor: world.editor,
    clients: world.clients,
    workers: world.workers,
    existingById: world.existingById,
    schedules: world.scoped,
    coachShiftSlots: world.coachShiftSlots,
    holidaySet: world.holidaySet,
    careCoachAnnualPool: (year, clientId) => world.annualPlannedSchedules.get(`${year}:${clientId}`) ?? [],
  }, (item, pass) => plannedDoc(item, pass.client, world.workers.get(item.workerId), pass.work, pass.hasWarning, item.id ?? `new-${serial++}`));
  return result.ok ? { planned: result.planned } : { code: result.code };
}

// ── 무작위 세계(라우트가 읽는 모양 그대로) ───────────────────────────────────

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
const pick = <T,>(random: () => number, items: readonly T[]): T => items[Math.floor(random() * items.length)];
const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

const DAYS = ["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"];
const PAIR = new Set(["활동지원", "자부담", "돌봄코치", "일용근로"]);

/** 30분 단위 아무 칸(자정 넘김 포함) — mixed 주제가 쓴다. */
function anySlot(random: () => number): [string, string, boolean] {
  const start = Math.floor(random() * 48) * 30;
  const end = (start + 30 * (1 + Math.floor(random() * 20))) % 1440;
  return [hhmm(start), hhmm(end), end < start];
}

/**
 * 한 요청의 주제 — 갈래마다 표본이 모이게 근무 모양을 좁힌다.
 * mixed: 아무 모양(없는·비활성 대상자·인력, 담당 빠짐 포함) · pair: 같은 대상자·같은 시간의 2인 지원
 * daily: 일일 한도(시니어 하드·기관형 대상자 축·방문형 근무자 축) · annual: 돌봄코치 연간 한도(연말 야간 포함)
 */
type Theme = "mixed" | "pair" | "daily" | "annual";
const THEMES: Record<Theme, {
  clients: string[]; workers: string[]; services: string[]; days: string[]; slot: (random: () => number) => [string, string, boolean]; pair: number;
}> = {
  mixed: {
    clients: ["c1", "c2", "c3", "c4", "c5", "c9"],
    workers: ["w1", "w2", "w3", "w4", "w5", "w9", "vacant"],
    services: ["활동지원", "자부담", "돌봄코치", "데이케어", "주간활동", "시니어", "일용근로", "방문요양", "방문목욕"],
    days: DAYS,
    slot: anySlot,
    pair: 0.4,
  },
  pair: {
    clients: ["c1", "c1", "c2"],
    workers: ["w1", "w2", "w3", "vacant"],
    services: ["활동지원", "활동지원", "자부담", "돌봄코치", "일용근로"],
    days: ["2026-12-31"],
    slot: (random) => pick(random, [["09:00", "11:00", false], ["10:00", "12:00", false], ["10:30", "11:30", false], ["11:00", "12:00", false]]),
    pair: 0.85,
  },
  daily: {
    clients: ["c1", "c2"],
    workers: ["w1", "w1", "w2", "vacant"],
    services: ["시니어", "데이케어", "데이케어", "주간활동", "활동지원", "활동지원", "방문요양", "방문목욕"],
    days: ["2026-12-30", "2026-12-31"],
    // 서로 이어지는 칸 — 겹치지 않고 하루 합이 한도를 넘게.
    slot: (random) => pick(random, [["00:00", "06:00", false], ["06:00", "10:00", false], ["10:00", "14:00", false], ["14:00", "17:00", false], ["17:00", "20:00", false], ["20:00", "21:30", false]]),
    pair: 0,
  },
  annual: {
    clients: ["c1", "c3", "c3", "c4"],
    workers: ["w1", "w2", "w3"],
    services: ["돌봄코치", "돌봄코치", "돌봄코치", "활동지원"],
    days: DAYS,
    slot: (random) => (random() < 0.5 ? anySlot(random) : pick(random, [["22:00", "02:00", true], ["20:00", "08:00", true], ["09:00", "10:00", false], ["13:00", "17:10", false]])),
    pair: 0.2,
  },
};

function randomShift(random: () => number, theme: Theme): Omit<ScheduleWriteInput, "note"> {
  const shape = THEMES[theme];
  const service = pick(random, shape.services);
  const [startTime, endTime, isOvernightEnd] = shape.slot(random);
  return {
    clientId: pick(random, shape.clients),
    workerId: pick(random, shape.workers),
    service,
    date: pick(random, shape.days),
    startTime,
    endTime,
    ...(isOvernightEnd && { isOvernightEnd: true }),
    ...(PAIR.has(service) && random() < shape.pair && { pairSupport: true }),
  };
}

function randomWorld(random: () => number): World {
  const theme = pick(random, ["mixed", "mixed", "pair", "daily", "annual", "annual"] as const);
  const loose = theme === "mixed";
  // mixed만 담당에서 빠진 인력·담당 목록이 없는 대상자·비활성 대상자가 섞인다.
  const staffOf = () => ["staff-1", "w1", "w2", "w3", "w4", "w5"].filter((uid) => !loose || random() < (uid === "staff-1" ? 0.7 : 0.85));
  const clients = new Map<string, Client>();
  const limits: Record<string, unknown> = { c1: 10, c2: undefined, c3: 3, c4: pick(random, [-1, "x", 6]), c5: undefined };
  for (const id of ["c1", "c2", "c3", "c4", "c5"]) {
    clients.set(id, {
      id, name: `대상자-${id}`, assignedStaffIds: loose && random() < 0.05 ? (undefined as unknown as string[]) : staffOf(),
      isActive: id !== "c5" || random() < 0.3, createdAt: "",
      ...(random() < 0.4 && { splitBonusAtMidnight: true }),
      ...(limits[id] !== undefined && { 돌봄코치AnnualLimit: limits[id] as number }),
    });
  }
  // 라우트는 없는 문서도 `{ id }`로 맵에 넣는다(getAll → snap.data() 없음).
  clients.set("c9", { id: "c9" } as Client);
  const workers = new Map<string, WorkerDoc>([
    ["w1", { name: "인력-w1", role: "worker", roles: ["worker"], isActive: true }],
    ["w2", { name: "인력-w2", role: "coach", roles: ["coach", "worker"], isActive: true }],
    ["w3", { name: "인력-w3", role: "worker", isActive: !loose || random() < 0.8 }],
    ["w4", { name: "인력-w4", role: "worker", roles: ["worker"], isActive: false }],
    ["w5", { name: "인력-w5", role: "coach", roles: ["coach"], isActive: true }],
    ["w9", undefined],
    ["vacant", undefined],
  ]);
  const holidaySet = new Set(DAYS.filter(() => random() < 0.3));
  const all: Schedule[] = [];
  const existingCount = Math.floor(random() * 8);
  for (let index = 0; index < existingCount; index += 1) {
    const shift = randomShift(random, theme);
    const client = clients.get(shift.clientId);
    // 저장돼 있는 근무는 실제로 저장될 수 있던 모양만 — 활성 대상자·문서 있는 인력(또는 공백).
    if (!client?.isActive || !["w1", "w2", "w3", "vacant"].includes(shift.workerId)) continue;
    const work = calcWork({ ...shift, isOvernightEnd: shift.isOvernightEnd ?? false, splitBonusAtMidnight: client.splitBonusAtMidnight === true }, holidaySet);
    all.push(plannedDoc({ ...shift, note: "" }, client, workers.get(shift.workerId), work, false, `e${index}`));
  }
  const updatable = all.map((schedule) => schedule.id);
  const items = Array.from({ length: 1 + Math.floor(random() * 4) }, (): ScheduleWriteInput => {
    const shift = { ...randomShift(random, theme), note: "" };
    if (updatable.length > 0 && random() < 0.35) return { ...shift, id: updatable.splice(Math.floor(random() * updatable.length), 1)[0] };
    return shift;
  });
  const existingById = new Map(all.filter((schedule) => items.some((item) => item.id === schedule.id)).map((schedule) => [schedule.id, schedule]));
  const mutatingIds = new Set(existingById.keys());
  // 라우트의 스코프 조회는 관여한 근무자·대상자 축의 D±2일 — 여기서는 저장된 근무 대부분을 순서 그대로 넘긴다.
  const scoped = all.filter(() => random() < 0.9);
  // 라우트처럼 돌봄코치 항목이 걸치는 (해, 대상자)마다 풀을 만들고 고치는 근무는 처음부터 뺀다.
  const annualPlannedSchedules = new Map<string, Schedule[]>();
  for (const item of items.filter((candidate) => candidate.service === "돌봄코치")) {
    for (const year of scheduleAttributedYears(item)) {
      annualPlannedSchedules.set(`${year}:${item.clientId}`, all.filter((schedule) =>
        schedule.clientId === item.clientId && schedule.service === "돌봄코치"
        && schedule.date >= `${Number(year) - 1}-12-31` && schedule.date <= `${year}-12-31` && !mutatingIds.has(schedule.id)));
    }
  }
  const coachShiftSlots: TimeSlot[] = random() < 0.5 ? [] : [{
    date: pick(random, DAYS), startTime: "08:00", endTime: "12:00", isOvernightEnd: false, workerId: "w2", clientId: "house-coach", id: "coach:1",
  }];
  return {
    editor: random() < 0.3 ? { uid: "staff-1", role: "staff" } : { uid: "admin-1", role: "admin" },
    items, clients, workers, existingById, scoped, coachShiftSlots, holidaySet, annualPlannedSchedules,
  };
}

describe("checkScheduleWriteBatch ≡ 옮기기 전 라우트 루프", () => {
  it("시드 고정 무작위 요청 4,000개 — 오류 코드, 통과하면 풀 전체(순서·값)", () => {
    const random = seeded(3_2_2026);
    const codes = new Map<string, number>();
    for (let round = 0; round < 4_000; round += 1) {
      const world = randomWorld(random);
      const legacy = legacyPostLoop(world);
      expect(newPostLoop(world), `round ${round}`).toEqual(legacy);
      const code = "code" in legacy ? legacy.code : legacy.planned.some((schedule) => schedule.hasWarning) ? "ok+warning" : "ok";
      codes.set(code, (codes.get(code) ?? 0) + 1);
    }
    // 판정의 모든 갈래를 지났는지 — 한쪽으로 쏠린 표본은 같다는 말을 하지 못한다.
    for (const code of [
      "ok", "ok+warning", "inactive-client", "invalid-assignment", "unassigned-client", "schedule-overlap",
      "pair-support-capacity-exceeded", "daily-limit-exceeded", "annual-limit-exceeded", "invalid-client-limit",
    ]) {
      expect(codes.get(code) ?? 0, code).toBeGreaterThanOrEqual(10);
    }
  });
});
