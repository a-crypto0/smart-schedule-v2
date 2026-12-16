// src/domain/schedule/scheduleWriteCheck.equivalence.test.ts
// 옮기기 전 라우트 루프(사본)와 `checkScheduleWriteBatch`를 같은 무작위 요청으로 돌려 결과가 같은지 본다(3-2 · B1 3-A).
//
// 아래 `legacyPostLoop`은 `server/routes/schedules.ts` POST의 항목 루프(3904288 시점)를 Firestore만 걷어 내고 그대로 옮긴 것이다 —
// 판정 순서·풀 갱신·연간 풀(고치는 근무는 처음부터 뺌)·`resolveCareCoachAnnualLimit`의 옛 던지기까지. 고치지 않는다 — 뒤에 바꾼 순서(설계 D3-05)는
// `withStaffScopeFirst`가 덧씌운다.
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

/** 옛 사본은 대상자 필드의 옛 이름을 읽는다(설계 U38 — 이름만 바뀌었다). `withLegacyNames`가 채운다. */
type LegacyClientNames = { assignedStaffIds?: string[]; 돌봄코치AnnualLimit?: unknown };

interface World {
  editor: { uid: string; role: "admin" | "staff" };
  items: ScheduleWriteInput[];
  clients: Map<string, Client & LegacyClientNames>;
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

/** 옛 사본에 넘길 세계 — 대상자마다 지금 이름의 값을 옛 이름에도 싣는다(사본은 고치지 않는다). */
function withLegacyNames(world: World): World {
  return {
    ...world,
    clients: new Map([...world.clients].map(([id, client]) => [id, {
      ...client,
      assignedStaffIds: client.assigneeIds,
      ...(client.careCoachAnnualLimit !== undefined && { 돌봄코치AnnualLimit: client.careCoachAnnualLimit }),
    }])),
  };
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
      id, name: `대상자-${id}`, assigneeIds: loose && random() < 0.05 ? (undefined as unknown as string[]) : staffOf(),
      isActive: id !== "c5" || random() < 0.3, createdAt: "",
      ...(random() < 0.4 && { splitBonusAtMidnight: true }),
      ...(limits[id] !== undefined && { careCoachAnnualLimit: limits[id] as number }),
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

/**
 * 설계 D3-05 — 사회복지사의 범위(담당) 검사를 대상자 활성·인력 배정보다 **먼저** 한다. 위 사본은 고치지 않고 그 순서만 덧씌운다:
 * 사본이 멈춘 항목(앞 항목까지만 넣어 다시 돌려 찾는다 — 항목은 순서대로 판정된다)이 범위 밖(저장할 대상자나 수정 전 대상자가 담당 아님)이면
 * 사본의 `inactive-client`·`invalid-assignment`는 `unassigned-client`가 된다. 범위 안이면 사본 그대로다.
 * (이 세계의 저장된 근무는 활성 대상자에만 있어 수정 전 대상자의 '지운 대상자' 판정은 갈리지 않는다.)
 */
function withStaffScopeFirst(world: World, legacy: ReturnType<typeof legacyPostLoop>): ReturnType<typeof legacyPostLoop> {
  if (world.editor.role !== "staff" || !("code" in legacy) || !["inactive-client", "invalid-assignment"].includes(legacy.code)) return legacy;
  const stoppedAt = world.items.findIndex((_, index) => "code" in legacyPostLoop(withLegacyNames({ ...world, items: world.items.slice(0, index + 1) })));
  const item = world.items[stoppedAt];
  const inScope = (clientId: string) => world.clients.get(clientId)?.assigneeIds?.includes(world.editor.uid) ?? false;
  const existing = item.id ? world.existingById.get(item.id) : undefined;
  return inScope(item.clientId) && (!existing || inScope(existing.clientId)) ? legacy : { code: "unassigned-client" };
}

describe("checkScheduleWriteBatch ≡ 옮기기 전 라우트 루프", () => {
  it("시드 고정 무작위 요청 4,000개 — 오류 코드, 통과하면 풀 전체(순서·값)", () => {
    const random = seeded(3_2_2026);
    const codes = new Map<string, number>();
    for (let round = 0; round < 4_000; round += 1) {
      const world = randomWorld(random);
      const legacy = withStaffScopeFirst(world, legacyPostLoop(withLegacyNames(world)));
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

// ── 시나리오 경고 모드(사용자 결정 2026-11-18) ──────────────────────────────
// `invalidAssignment: "warn"`은 판정 2(배정)만 막지 않고 이유를 통과 결과에 싣는다. 같은 무작위 세계로 세 가지를 본다:
//  ① 막는 모드가 배정 때문에 막지 않은 세계는 경고 모드도 결과가 같다(경고도 없다).
//  ② 경고 모드의 결과(오류 코드·통과하면 풀 전체)는 "배정만 맞춘 같은 세계"를 막는 모드로 돌린 결과와 같다 — 뒤 판정을 그대로 받는다.
//  ③ 경고는 막는 모드가 막았을 그 항목에 같은 이유로 붙는다.

/** 저장 문서 모양 — 인력 문서가 없어도(경고 모드) 이름은 빈칸으로 둔다. 두 쪽이 같은 것을 쓴다. */
function lenientDoc(item: ScheduleWriteInput, client: Client, worker: WorkerDoc, result: WorkCalcResult, hasWarning: boolean, id: string): Schedule {
  return plannedDoc(item, client, worker ?? { name: "" }, result, hasWarning, id);
}

function runBatch(world: World, mode: "block" | "warn") {
  let serial = 0;
  const issues: Array<{ index: number; reason: string }> = [];
  const result = checkScheduleWriteBatch(world.items, {
    editor: world.editor,
    clients: world.clients,
    workers: world.workers,
    existingById: world.existingById,
    schedules: world.scoped,
    coachShiftSlots: world.coachShiftSlots,
    holidaySet: world.holidaySet,
    careCoachAnnualPool: (year, clientId) => world.annualPlannedSchedules.get(`${year}:${clientId}`) ?? [],
    ...(mode === "warn" && { invalidAssignment: "warn" as const }),
  }, (item, pass, index) => {
    if (pass.assignmentIssue) issues.push({ index, reason: pass.assignmentIssue.reason });
    return lenientDoc(item, pass.client, world.workers.get(item.workerId), pass.work, pass.hasWarning, item.id ?? `new-${serial++}`);
  });
  return { outcome: result.ok ? { planned: result.planned } : { code: result.code, index: result.index }, issues, result };
}

/** 배정만 맞춘 세계 — 항목의 인력을 활성 지원인력(같은 이름)으로, 모든 대상자의 담당에 넣는다. 그 밖(staff 담당·활성)은 그대로. */
function assignableWorld(world: World): World {
  const ids = [...new Set(world.items.map((item) => item.workerId).filter((id) => !isVacantWorkerId(id)))];
  const workers = new Map(world.workers);
  for (const id of ids) workers.set(id, { name: world.workers.get(id)?.name ?? "", role: "worker", roles: ["worker"], isActive: true });
  const clients = new Map([...world.clients].map(([id, client]) => [id, client.isActive === undefined && !client.name
    ? client // 문서 없는 대상자(`{ id }`)는 그대로 — 활성 판정이 먼저 막는다
    : { ...client, assigneeIds: [...(client.assigneeIds ?? []), ...ids] }]));
  return { ...world, workers, clients };
}

/** 시나리오를 만든 뒤 담당에서 빠진 인력 — 항목 하나의 인력을 모든 대상자의 담당에서 뺀다(배정 실패를 모든 주제에 고루 섞는다). */
function droppedWorld(world: World, random: () => number): World {
  const candidates = world.items.map((item) => item.workerId).filter((id) => !isVacantWorkerId(id));
  if (candidates.length === 0 || random() < 0.5) return world;
  const dropped = pick(random, candidates);
  return {
    ...world,
    clients: new Map([...world.clients].map(([id, client]) => [id, client.assigneeIds
      ? { ...client, assigneeIds: client.assigneeIds.filter((uid) => uid !== dropped) }
      : client])),
  };
}

describe("checkScheduleWriteBatch — 시나리오 경고 모드는 배정 판정만 건너뛴다", () => {
  it("시드 고정 무작위 요청 4,000개 — ① 같은 결과 ② 배정을 맞춘 세계와 같은 결과 ③ 막았을 항목·이유에 경고", () => {
    const random = seeded(2026_11_18);
    const seen = new Map<string, number>();
    for (let round = 0; round < 4_000; round += 1) {
      const world = droppedWorld(randomWorld(random), random);
      const strict = runBatch(world, "block");
      const warned = runBatch(world, "warn");
      const oracle = runBatch(assignableWorld(world), "block");
      expect(strict.issues, `round ${round} 막는 모드에는 경고가 없다`).toEqual([]);

      const strictFailure = strict.result.ok ? null : strict.result;
      const warnedStop = warned.result.ok ? Infinity : warned.result.index;
      const blockedByAssignment = strictFailure?.code === "invalid-assignment";
      if (strictFailure?.code !== "invalid-assignment") {
        // ① 막는 모드가 통과했거나 배정 아닌 이유로 멈췄다 — 그 앞의 항목은 배정을 통과했으니 경고도 없다.
        expect(warned.outcome, `round ${round} ①`).toEqual(strict.outcome);
        expect(warned.issues, `round ${round} ①`).toEqual([]);
      } else if (warnedStop > strictFailure.index) {
        // ③ 막는 모드가 멈춘 항목에 같은 이유의 경고가 붙는다(그 항목이 경고 모드에서 뒤 판정까지 통과했을 때).
        expect(warned.issues.find((issue) => issue.index === strictFailure.index), `round ${round} ③`)
          .toEqual({ index: strictFailure.index, reason: strictFailure.details.reason });
      }
      // ② 경고 모드 = 배정을 맞춘 세계의 막는 모드.
      expect(warned.outcome, `round ${round} ②`).toEqual(oracle.outcome);

      const label = blockedByAssignment
        ? `assignment→${warned.result.ok ? "ok" : warned.result.code}`
        : strict.result.ok ? "ok" : strict.result.code;
      seen.set(label, (seen.get(label) ?? 0) + 1);
    }
    // 배정에서 막혔던 요청이 경고 모드에서 통과도 하고 뒤 판정에 막히기도 해야 ②가 무엇을 말한다.
    for (const label of [
      "assignment→ok", "assignment→schedule-overlap", "assignment→unassigned-client", "assignment→annual-limit-exceeded",
      "assignment→daily-limit-exceeded", "assignment→pair-support-capacity-exceeded", "assignment→inactive-client",
    ]) {
      expect(seen.get(label) ?? 0, label).toBeGreaterThanOrEqual(5);
    }
  });
});
