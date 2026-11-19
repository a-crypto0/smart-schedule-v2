// src/domain/schedule/scheduleSaveValidation.split.test.ts
// 화면 판정(`validateScheduleSave`)을 보낼 묶음(`planScheduleSave`) → 판정 → 화면용 모양(`scheduleCheckOutcome`) → 문구(`describeScheduleSave`)로
// 나눈 것(3-4 3-b — 서버 사전 판정이 같은 문구 길을 쓰게)이 **옛 함수와 같은 결과**인지 무작위로 대조한다.
// 아래 `legacyValidateScheduleSave`는 나누기 직전(de7a052)의 함수를 그대로 옮긴 사본이다 — 고치지 않는다.
// 무작위 입력: 대상자 5명(담당·비활성·연간 한도 형식)·인력 5명(역할·활성)·저장된 근무(2인 표시 포함)·새 근무 또는 수정(절반은 같은 근무에서
// 2인 표시만 바꾸고 같은 시간에 짝을 하나·둘 둔다)·편집자·근무 창/끌기·시나리오 경고 모드·연간 풀 유무를 섞는다. 4,000회.
import { describe, expect, it } from "vitest";
import { findPairSupportPartners } from "@/domain/schedule/pairSupport";
import { scheduleErrorMessage } from "@/domain/schedule/scheduleErrorMessage";
import {
  annualLimitMessage,
  dailyLimitMessage,
  scenarioAssignmentWarning,
  validateScheduleSave,
  type ScheduleSaveInput,
  type ScheduleSaveValidation,
} from "@/domain/schedule/scheduleSaveValidation";
import { checkScheduleWriteBatch, type ScheduleWriteFailure, type ScheduleWritePass } from "@/domain/schedule/scheduleWriteCheck";
import { resavedScheduleWriteInput } from "@/domain/schedule/scheduleWriteInput";
import type { Client, Schedule, ScheduleWriteInput, Worker } from "@/types";

// ── 옛 함수 사본(de7a052) ─────────────────────────────────────────────────────

const UNPAIR_FIRST_MESSAGE = "2인 동시 지원을 풀려면 함께 지원하는 근무의 시간을 먼저 바꾸거나 삭제하세요.";

function legacyInvalidAssignmentMessage(
  reason: Extract<ScheduleWriteFailure, { code: "invalid-assignment" }>["details"]["reason"],
  workerName: string,
): string {
  switch (reason) {
    case "not-assigned":
      return `${workerName} 님은 이 대상자의 담당 지원인력이 아닙니다. 관리 › 대상자에서 담당을 확인해 주세요.`;
    case "not-worker":
      return `${workerName} 님은 지원인력 역할이 없어 배정할 수 없습니다.`;
    default:
      return `${workerName} 님은 사용 중지됐거나 지원인력 목록에 없어 배정할 수 없습니다.`;
  }
}

function legacyFailureMessage(failure: ScheduleWriteFailure, workerName: string): string {
  switch (failure.code) {
    case "schedule-overlap":
    case "pair-support-capacity-exceeded":
      return failure.details.message;
    case "daily-limit-exceeded":
      return dailyLimitMessage(failure.details);
    case "annual-limit-exceeded":
      return annualLimitMessage(failure.details);
    case "invalid-assignment":
      return legacyInvalidAssignmentMessage(failure.details.reason, workerName);
    case "unassigned-client":
      return "담당하지 않는 대상자의 일정을 수정할 수 없습니다.";
    default:
      return scheduleErrorMessage(failure.code, "저장할 수 없습니다.");
  }
}

function legacyWorkerNameOf(input: ScheduleSaveInput): string {
  const { item, previous, workers } = input;
  return workers.find((worker) => worker.id === item.workerId)?.name
    ?? (previous?.workerId === item.workerId ? previous.workerName : undefined)
    ?? (input.workerName || undefined)
    ?? "선택한 지원인력";
}

function legacyPlannedSchedule(entry: ScheduleWriteInput, pass: ScheduleWritePass, index: number): Schedule {
  return {
    ...entry,
    id: entry.id ?? `planned-save-${index}`,
    clientName: pass.client.name,
    workerName: "",
    hours: pass.work.effectiveHours,
    createdBy: "",
    updatedBy: "",
    createdAt: "",
    updatedAt: "",
  };
}

function legacyValidateScheduleSave(input: ScheduleSaveInput): ScheduleSaveValidation {
  const { item, previous, schedules, workers } = input;
  const slot = { ...item, pairSupport: item.pairSupport === true };
  const partners = input.flagPairPartners && item.pairSupport
    ? findPairSupportPartners(slot, [...schedules]).filter((partner) => !partner.pairSupport)
    : [];
  const partnerSaves = partners.map((partner) => ({
    id: partner.id,
    data: { ...resavedScheduleWriteInput(partner), pairSupport: true },
  }));
  const items: ScheduleWriteInput[] = [...partnerSaves.map(({ id, data }) => ({ ...data, id })), item];
  const mutatingIds = new Set(items.flatMap((entry) => (entry.id ? [entry.id] : [])));
  const existingById = new Map<string, Pick<Schedule, "clientId">>(partners.map((partner) => [partner.id, partner]));
  if (item.id && previous) existingById.set(item.id, previous);

  const passes: ScheduleWritePass[] = [];
  const annual = input.careCoachAnnualSchedules;
  const result = checkScheduleWriteBatch(items, {
    editor: input.editor,
    clients: new Map(input.clients.map((client) => [client.id, client])),
    workers: new Map(workers.map((worker) => [worker.id, worker])),
    existingById,
    schedules: [...schedules],
    coachShiftSlots: [],
    holidaySet: input.holidaySet,
    ...(input.invalidAssignment && { invalidAssignment: input.invalidAssignment }),
    careCoachAnnualPool: (_year, clientId) => annual === null
      ? null
      : annual.filter((schedule) => schedule.clientId === clientId && !mutatingIds.has(schedule.id)),
  }, (entry, pass, index) => {
    passes[index] = pass;
    return legacyPlannedSchedule(entry, pass, index);
  });

  if (!result.ok) {
    const partner = partners[result.index];
    if (partner) {
      const message = legacyFailureMessage(result, partner.workerName);
      return {
        ok: false,
        code: result.code,
        message: result.code === "inactive-client" || result.code === "unassigned-client"
          ? message
          : `함께 지원하는 ${partner.workerName} 근무(${partner.startTime}~${partner.endTime})를 2인 동시 지원으로 표시하지 못했습니다. ${message}`,
      };
    }
    const unpairing = result.code === "schedule-overlap" && result.details.axis === "client"
      && !item.pairSupport && previous?.pairSupport === true
      && findPairSupportPartners(slot, [...schedules]).some((other) => other.pairSupport === true);
    return { ok: false, code: result.code, message: unpairing ? UNPAIR_FIRST_MESSAGE : legacyFailureMessage(result, legacyWorkerNameOf(input)) };
  }

  const mainPass = passes[items.length - 1];
  const warnings = mainPass.dailyLimitExcess ? [dailyLimitMessage(mainPass.dailyLimitExcess)] : [];
  const assignmentWarnings = passes.flatMap((pass, index) => (pass.assignmentIssue
    ? [scenarioAssignmentWarning(pass.assignmentIssue.reason, partners[index]?.workerName ?? legacyWorkerNameOf(input))]
    : []));
  return { ok: true, partners, partnerSaves, hasWarning: mainPass.hasWarning, warnings, assignmentWarnings };
}

// ── 무작위 입력 ──────────────────────────────────────────────────────────────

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
const pick = <T,>(random: () => number, list: readonly T[]): T => list[Math.floor(random() * list.length)];

const CLIENTS: Client[] = [
  { id: "c1", name: "대상자 1", assignedStaffIds: ["w1", "w2", "w3", "w4", "w5", "staff-1"], isActive: true, createdAt: "", 돌봄코치AnnualLimit: 10 },
  { id: "c2", name: "대상자 2", assignedStaffIds: ["w1", "w2", "staff-1"], isActive: true, createdAt: "" },
  { id: "c3", name: "대상자 3", assignedStaffIds: ["w1", "w2", "w3"], isActive: true, createdAt: "", 돌봄코치AnnualLimit: 3 },
  { id: "c4", name: "대상자 4", assignedStaffIds: ["w1", "staff-1"], isActive: false, createdAt: "" },
  { id: "c5", name: "대상자 5", assignedStaffIds: ["w1", "w2", "staff-1"], isActive: true, createdAt: "", 돌봄코치AnnualLimit: "제한 없음" as unknown as number },
] as Client[];
const WORKERS: Worker[] = [
  { id: "w1", name: "인력 1", role: "worker", isActive: true, createdAt: "" },
  { id: "w2", name: "인력 2", role: "worker", isActive: true, createdAt: "" },
  { id: "w3", name: "인력 3", role: "worker", roles: ["coach", "worker"], isActive: true, createdAt: "" },
  { id: "w4", name: "인력 4", role: "worker", isActive: false, createdAt: "" },
  { id: "w5", name: "인력 5", role: "coach", roles: ["coach"], isActive: true, createdAt: "" },
];
const WORKER_IDS = ["w1", "w1", "w2", "w2", "w3", "w4", "w5", "w9", "vacant"];
const SERVICES = ["활동지원", "활동지원", "자부담", "돌봄코치", "돌봄코치", "데이케어", "시니어", "방문요양", "일용근로"];
const DAYS = ["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01"];
const SLOTS: Array<[string, string, boolean]> = [
  ["09:00", "11:00", false], ["10:00", "12:00", false], ["10:30", "11:30", false], ["08:00", "16:00", false],
  ["13:00", "17:00", false], ["00:00", "10:00", false], ["22:00", "02:00", true], ["20:00", "08:00", true],
];

function randomShift(random: () => number, id: string): Schedule {
  const [startTime, endTime, overnight] = pick(random, SLOTS);
  const workerId = pick(random, WORKER_IDS);
  return {
    id, date: pick(random, DAYS), clientId: pick(random, ["c1", "c1", "c2", "c3", "c4", "c5"]), clientName: "", service: pick(random, SERVICES),
    workerId, workerName: workerId === "vacant" ? "공백" : `이름-${workerId}`, startTime, endTime, ...(overnight && { isOvernightEnd: true }),
    ...(random() < 0.35 && { pairSupport: true }),
    hours: 2 + Math.floor(random() * 6), note: "", createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
  };
}

function randomInput(random: () => number): ScheduleSaveInput {
  const stored = Array.from({ length: 1 + Math.floor(random() * 6) }, (_, index) => randomShift(random, `e${index}`));
  const shape = randomShift(random, "new");
  const editing = random() < 0.35 ? pick(random, stored) : undefined;
  const { id: _id, clientName: _c, workerName: _w, hours: _h, createdBy: _cb, updatedBy: _ub, createdAt: _ca, updatedAt: _ua, ...write } = shape;
  void [_id, _c, _w, _h, _cb, _ub, _ca, _ua];
  // 수정의 절반은 같은 근무에서 2인 표시만 바꾼다(표시 풀기·붙이기 갈래) — 같은 시간에 다른 인력의 짝 하나를 둔다.
  const toggle = editing !== undefined && random() < 0.5;
  if (toggle) stored.push({ ...editing, id: "mate", workerId: pick(random, ["w1", "w2"]), pairSupport: random() < 0.7 });
  if (toggle && random() < 0.4) stored.push({ ...editing, id: "mate-2", workerId: "w3", pairSupport: true });
  const item: ScheduleWriteInput = editing && toggle
    ? { ...resavedScheduleWriteInput(editing), id: editing.id, pairSupport: !editing.pairSupport }
    : { ...write, ...(editing && { id: editing.id }) };
  const annualYear = item.date.slice(0, 4);
  return {
    item,
    ...(editing && { previous: editing }),
    ...(random() < 0.2 && { workerName: "넘겨받은 이름" }),
    editor: random() < 0.5 ? { uid: "staff-1", role: "staff" } : { uid: "admin-1", role: "admin" },
    clients: CLIENTS,
    workers: WORKERS,
    schedules: stored,
    holidaySet: new Set(["2027-01-01"]),
    careCoachAnnualSchedules: random() < 0.5
      ? null
      : [...stored, randomShift(random, "y1"), randomShift(random, "y2")]
        .map((schedule) => ({ ...schedule, service: "돌봄코치", date: random() < 0.5 ? `${annualYear}-06-01` : schedule.date })),
    flagPairPartners: random() < 0.6,
    ...(random() < 0.3 && { invalidAssignment: random() < 0.5 ? "warn" : "block" }),
  };
}

describe("validateScheduleSave 나누기 전후 같음 — 옛 함수 사본과 무작위 4,000회", () => {
  it("코드·문구·짝·보낼 묶음·경고·시나리오 경고가 모두 같다", () => {
    const random = seeded(20261118);
    const tally = new Map<string, number>();
    for (let run = 0; run < 4000; run += 1) {
      const input = randomInput(random);
      const legacy = legacyValidateScheduleSave(input);
      expect(validateScheduleSave(input), `입력 ${run}`).toEqual(legacy);
      const key = legacy.ok
        ? (legacy.partnerSaves.length > 0 ? "통과·짝" : legacy.assignmentWarnings.length > 0 ? "통과·배정 경고" : legacy.warnings.length > 0 ? "통과·경고" : "통과")
        : legacy.message.startsWith("함께 지원하는") ? "짝에서 막힘" : legacy.message === UNPAIR_FIRST_MESSAGE ? "표시 풀기" : legacy.code;
      tally.set(key, (tally.get(key) ?? 0) + 1);
    }
    // 갈래마다 표본이 있다.
    for (const key of [
      "통과", "통과·짝", "통과·배정 경고", "통과·경고", "짝에서 막힘", "표시 풀기", "inactive-client", "invalid-assignment",
      "unassigned-client", "schedule-overlap", "pair-support-capacity-exceeded", "daily-limit-exceeded", "invalid-client-limit",
      "annual-limit-exceeded",
    ]) {
      expect(tally.get(key) ?? 0, key).toBeGreaterThan(0);
    }
  });
});
