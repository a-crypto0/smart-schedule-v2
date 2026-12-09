// src/domain/schedule/scheduleSaveValidation.ts
// 화면(근무 창·끌기)이 근무를 보내기 전에 하는 판정 — 서버 저장 판정(`checkScheduleWriteBatch`)을 **그대로** 화면이 가진
// 데이터(검증 조회 결과·대상자·인력 목록)로 돌리고, 실패를 화면 문구로 바꾼다(A5-052).
//
// 예전에는 근무 창 안의 190줄 저장 흐름과 끌기 훅이 겹침·일일 한도·연간 한도를 각자 다시 짰다 — 판정 순서가 서버와 달라
// 여러 문제가 겹치면 다른 이유를 보였고, 끌기는 공백 근무를 겹침으로 막았으며, 연간 한도 문구가 "N시간"과 "Nh"로 갈렸다.
// 이제 같은 입력이면 서버·근무 창·끌기가 같은 오류 **코드**를 내고, 근무 창과 끌기는 같은 **문구**를 보인다.
//
// 서버와 다른 점(화면이 모르는 것 — 서버가 최종 판정한다):
//  - 겸직(주거코치+지원인력)의 주거코치 근무는 읽지 않는다(인력 축 겹침에서 빠진다).
//  - 함께 표시하는 짝의 인력 축은 그 짝 인력의 다른 근무를 읽지 않아 대상자 축 조회에 잡힌 것만 본다.
//  - 돌봄코치 연간 누계는 호출부가 읽었을 때만(`careCoachAnnualSchedules` — 근무 창·끌기 복사). 끌기 이동은 읽지 않는다.
//
// 2인 동시 지원: 근무 창은 겹치는 짝 중 표시가 없는 것에 표시를 **함께** 붙여 한 요청으로 보낸다. 서버는 항목을 순서대로
// 판정하므로 짝을 **먼저** 넣어 판정하고 그 순서로 보낸다. 짝에서 막히면 어느 근무 때문인지 말한다(A5-020).
//
// 시나리오(what-if) 편집은 배정할 수 없는 인력만 막지 않는다(`invalidAssignment: "warn"` — 사용자 결정 2026-11-18). 시나리오에
// 넣고 "반영할 때 막힌다"는 경고(`assignmentWarnings`)를 돌려준다. 그 근무도 겹침·한도 같은 뒤 판정은 그대로 받는다.
import { canEditScheduling, hasRole } from "@/domain/access/roles";
import type { DailyLimitExcess } from "@/domain/schedule/dailyLimit";
import { findPairSupportPartners } from "@/domain/schedule/pairSupport";
import { scheduleErrorMessage } from "@/domain/schedule/scheduleErrorMessage";
import {
  readScheduleCheckOutcome,
  scheduleCheckOutcome,
  type ScheduleCheckFailure,
  type ScheduleCheckOutcome,
} from "@/domain/schedule/scheduleCheckOutcome";
import {
  checkScheduleWriteBatch,
  type InvalidAssignmentReason,
  type ScheduleWritePass,
} from "@/domain/schedule/scheduleWriteCheck";
import { resavedScheduleWriteInput } from "@/domain/schedule/scheduleWriteInput";
import { round2 } from "@/domain/shared/rounding";
import type { AppUser, Client, Schedule, ScheduleWriteInput, Worker } from "@/types";
import { hasAnnualLimit } from "@/domain/service/serviceRegistry";

/** 저장하는 사람 — 서버(`requireScheduleEditor`)와 같은 정규화: admin이 staff보다 우선. 편집 권한이 없으면 null. */
export function scheduleWriteEditorOf(user: AppUser | null): { uid: string; role: "admin" | "staff" } | null {
  if (!user || !canEditScheduling(user)) return null;
  return { uid: user.uid, role: hasRole(user, "admin") ? "admin" : "staff" };
}

/** 돌봄코치 근무는 연간 누계를 읽어야 넘침을 판정할 수 있다 — 호출부가 이때만 읽는다. */
export function needsCareCoachAnnualSchedules(item: Pick<ScheduleWriteInput, "service">): boolean {
  return hasAnnualLimit(item.service);
}

export interface ScheduleSaveInput {
  /** 저장할 근무(쓰기 계약). 수정·이동이면 id가 있다 */
  item: ScheduleWriteInput;
  /** 수정·이동 전 문서 — 새 근무면 넣지 않는다 */
  previous?: Pick<Schedule, "clientId" | "workerId" | "workerName" | "pairSupport">;
  editor: { uid: string; role: "admin" | "staff" };
  clients: readonly Client[];
  workers: readonly Worker[];
  /** 검증 조회 결과 — 저장할 날 ±1일의 같은 대상자·같은 근무자 근무(수정 전 문서 포함) */
  schedules: readonly Schedule[];
  holidaySet: Set<string>;
  /**
   * 그 해 이 대상자의 돌봄코치 근무(시작일의 해 기준 조회 — 전년 12/31부터). 읽지 않았으면 null —
   * 한도 값 형식만 보고 넘침은 서버가 판정한다.
   */
  careCoachAnnualSchedules: readonly Schedule[] | null;
  /** 2인 동시 지원이면 표시 없는 짝에 표시를 함께 붙인다(근무 창). 끌기는 붙이지 않는다 */
  flagPairPartners: boolean;
  /**
   * 배정할 수 없는 인력 — 없거나 "block"이면 막는다(실제 근무표). "warn"은 시나리오 편집만: 저장하고 경고를 돌려준다.
   * 화면은 쓰기 대상(`ScheduleEditorApi.target`)이 시나리오일 때만 "warn"을 넘긴다.
   */
  invalidAssignment?: "block" | "warn";
  /** 문구에 쓸 인력 이름 — 인력이 목록에 없을 때(사용 중지) 끌기 복사처럼 수정 전 문서가 없으면 이것을 쓴다 */
  workerName?: string;
}

/** 함께 2인 표시를 붙여 **본 근무보다 먼저** 보낼 짝 한 건. */
interface PartnerSave {
  id: string;
  data: Omit<ScheduleWriteInput, "id">;
}

export type ScheduleSaveValidation =
  | {
      ok: true;
      /** 표시를 함께 붙일 짝(저장된 문서) — 저장 뒤 안내 문구에 이름을 쓴다 */
      partners: Schedule[];
      /** 그 짝의 저장 입력 — 이 순서대로 본 근무 **앞에** 한 요청으로 보낸다 */
      partnerSaves: PartnerSave[];
      /** 본 근무가 소프트 일일 한도를 넘었다 — 근무에 경고 표시를 싣는다 */
      hasWarning: boolean;
      /** 저장 전에 알릴 경고(소프트 일일 한도) — 막지 않는다. 시니어 회차 경고는 이번 달 근무를 가진 근무 창이 더한다 */
      warnings: string[];
      /** 시나리오에 **넣은 뒤** 알릴 배정 경고(`invalidAssignment: "warn"`만 — 짝 먼저, 본 근무 나중). 막는 모드에서는 늘 비었다 */
      assignmentWarnings: string[];
    }
  | { ok: false; code: ScheduleCheckFailure["code"]; message: string };

const UNPAIR_FIRST_MESSAGE = "2인 동시 지원을 풀려면 함께 지원하는 근무의 시간을 먼저 바꾸거나 삭제하세요.";

/** "일일 3시간을 초과합니다. (현재 2시간 + 신규 2.0시간)" — 근무 창·끌기가 같은 문구를 쓴다(막을 때도 경고할 때도). */
export function dailyLimitMessage({ limitHours, usedHours, addedHours }: Omit<DailyLimitExcess, "hard">): string {
  return `일일 ${limitHours}시간을 초과합니다. (현재 ${round2(usedHours)}시간 + 신규 ${addedHours.toFixed(1)}시간)`;
}

/** "연간 한도 240시간을 초과합니다. (남은 시간 2.0시간)" — 예전 끌기는 "연간 한도 240h를 초과합니다."였다(A5-052). */
export function annualLimitMessage({ limitHours, remainingHours }: { limitHours: number; remainingHours: number }): string {
  return `연간 한도 ${limitHours}시간을 초과합니다. (남은 시간 ${remainingHours.toFixed(1)}시간)`;
}

function invalidAssignmentMessage(
  reason: InvalidAssignmentReason,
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

/**
 * 시나리오에 배정할 수 없는 인력의 근무를 넣은 뒤의 경고 — 반영(실제 근무표로 옮기기) 때 서버가 막는 이유와 먼저 할 일.
 * 이유마다 한 문구다. 근무 창·끌기가 같은 문구를 쓴다.
 */
export function scenarioAssignmentWarning(reason: InvalidAssignmentReason, workerName: string): string {
  const lead = `시나리오에 넣었습니다. 다만 ${workerName} 님은`;
  switch (reason) {
    case "not-assigned":
      return `${lead} 이 대상자의 담당 지원인력이 아니라 반영할 때 막힙니다 — 관리 › 대상자에서 담당을 먼저 추가하세요.`;
    case "not-worker":
      return `${lead} 지원인력 역할이 없어 반영할 때 막힙니다 — 다른 지원인력으로 바꾸거나 관리 › 지원인력·계정에서 역할을 먼저 추가하세요.`;
    case "worker-inactive":
      return `${lead} 사용 중지된 계정이라 반영할 때 막힙니다 — 다른 지원인력으로 바꾸거나 관리 › 지원인력·계정에서 계정을 다시 켜세요.`;
    case "worker-missing":
      return `${lead} 사용 중지됐거나 지원인력 목록에 없어 반영할 때 막힙니다 — 다른 지원인력으로 바꾸세요.`;
  }
}

/** 판정 실패 → 화면 문구. 세부가 있는 실패(겹침 시각·한도 시간·인력 이름)는 그 값으로, 나머지는 서버 오류와 같은 문구다. */
function failureMessage(failure: ScheduleCheckFailure, workerName: string): string {
  switch (failure.code) {
    case "schedule-overlap":
    case "pair-support-capacity-exceeded":
      return failure.message;
    case "daily-limit-exceeded":
      return dailyLimitMessage(failure);
    case "annual-limit-exceeded":
      return annualLimitMessage(failure);
    case "invalid-assignment":
      return invalidAssignmentMessage(failure.reason, workerName);
    case "unassigned-client":
      return "담당하지 않는 대상자의 일정을 수정할 수 없습니다.";
    default:
      return scheduleErrorMessage(failure.code, "저장할 수 없습니다.");
  }
}

/** 문구에 쓸 인력 이름 — 목록에 없으면(사용 중지) 수정 전 문서의 이름·넘겨받은 이름, 그것도 없으면 "선택한 지원인력". */
function workerNameOf(input: ScheduleSaveInput): string {
  const { item, previous, workers } = input;
  return workers.find((worker) => worker.id === item.workerId)?.name
    ?? (previous?.workerId === item.workerId ? previous.workerName : undefined)
    ?? (input.workerName || undefined)
    ?? "선택한 지원인력";
}

/** 판정 풀에 넣을 계획 근무 — 다음 항목의 겹침·한도 누계에 쓰는 필드만 채운다. */
function plannedSchedule(entry: ScheduleWriteInput, pass: ScheduleWritePass, index: number): Schedule {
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

/** 보낼 묶음 — 근무 창이면 2인 표시를 함께 붙일 짝을 먼저, 본 근무를 마지막에. */
export interface ScheduleSavePlan {
  /** 판정·전송 순서 그대로의 쓰기 입력(짝은 id와 `pairSupport: true`를 싣는다) */
  items: ScheduleWriteInput[];
  partners: Schedule[];
  partnerSaves: PartnerSave[];
}

/**
 * 보낼 묶음을 정한다 — 2인 동시 지원이면 `schedules`(저장할 날 ±1일의 근무 — 같은 대상자의 근무만 쓴다)에서 표시 없는 짝을 찾아
 * 먼저 넣는다(서버는 항목을 순서대로 판정한다). 판정은 하지 않는다 — 화면 판정(`validateScheduleSave`)과 서버 사전 판정이 같은 묶음을 판정한다.
 */
export function planScheduleSave(input: ScheduleSaveInput): ScheduleSavePlan {
  const { item, schedules } = input;
  const partners = input.flagPairPartners && item.pairSupport
    ? findPairSupportPartners(item, [...schedules]).filter((partner) => !partner.pairSupport)
    : [];
  const partnerSaves = partners.map((partner) => ({
    id: partner.id,
    data: { ...resavedScheduleWriteInput(partner), pairSupport: true },
  }));
  return { items: [...partnerSaves.map(({ id, data }) => ({ ...data, id })), item], partners, partnerSaves };
}

/**
 * 판정 결과(화면 판정이든 서버 사전 판정이든 같은 모양 — `scheduleCheckOutcome`) → 화면 결과.
 * 짝에서 막히면 어느 근무 때문인지 말하고(A5-020), 표시를 풀려는데 표시된 짝과 겹치면 먼저 할 일을 말한다 — 둘 다 `schedules`의 같은 대상자 근무로 안다.
 */
export function describeScheduleSave(
  input: ScheduleSaveInput,
  plan: ScheduleSavePlan,
  outcome: ScheduleCheckOutcome,
): ScheduleSaveValidation {
  const { item, previous, schedules } = input;
  const { partners, partnerSaves } = plan;
  if (!outcome.ok) {
    const { failure } = outcome;
    const partner = partners[outcome.index];
    if (partner) {
      // 대상자 단위 실패(비활성·담당 아님·지워진 수정 전 대상자)는 짝 때문이 아니다 — 그대로 말한다.
      const message = failureMessage(failure, partner.workerName);
      return {
        ok: false,
        code: failure.code,
        message: failure.code === "inactive-client" || failure.code === "unassigned-client" || failure.code === "client-not-found"
          ? message
          : `함께 지원하는 ${partner.workerName} 근무(${partner.startTime}~${partner.endTime})를 2인 동시 지원으로 표시하지 못했습니다. ${message}`,
      };
    }
    // 표시를 풀려는데 표시된 짝과 여전히 겹치면, 무엇을 먼저 해야 하는지 알려 준다.
    const unpairing = failure.code === "schedule-overlap" && failure.axis === "client"
      && !item.pairSupport && previous?.pairSupport === true
      && findPairSupportPartners(item, [...schedules]).some((other) => other.pairSupport === true);
    return { ok: false, code: failure.code, message: unpairing ? UNPAIR_FIRST_MESSAGE : failureMessage(failure, workerNameOf(input)) };
  }

  const main = outcome.items[plan.items.length - 1];
  const warnings = main.dailyLimitExcess ? [dailyLimitMessage(main.dailyLimitExcess)] : [];
  const assignmentWarnings = outcome.items.flatMap((entry, index) => (entry.assignmentIssue
    ? [scenarioAssignmentWarning(entry.assignmentIssue, partners[index]?.workerName ?? workerNameOf(input))]
    : []));
  return { ok: true, partners, partnerSaves, hasWarning: main.hasWarning, warnings, assignmentWarnings };
}

/**
 * 서버 사전 판정을 받지 못했을 때(요청 실패·모르는 응답) — 막지 않고 보낸다. 저장 트랜잭션이 같은 코드로 최종 판정한다.
 * 소프트 일일 한도 경고는 알 수 없어 보이지 않는다(근무의 경고 표시는 서버가 다시 정한다).
 */
export function uncheckedScheduleSave(plan: ScheduleSavePlan): ScheduleSaveValidation {
  return { ok: true, partners: plan.partners, partnerSaves: plan.partnerSaves, hasWarning: false, warnings: [], assignmentWarnings: [] };
}

/**
 * 서버 사전 판정(POST /api/schedules/check)으로 화면 결과를 만든다 — 사회복지사의 근무 창·끌기(3-4 3-b · 계획 5.3).
 * 보낼 묶음을 정하고(`planScheduleSave` — `input.schedules`는 저장할 대상자의 그날 ±1일이면 된다), `send`가 돌려준 응답 본문을 읽어
 * 화면 판정과 같은 문구로 바꾼다(`describeScheduleSave`). 요청이 실패하거나(네트워크·5xx·429) 응답 모양이 어긋나면 **막지 않고**
 * 판정 없이 보낸다(`uncheckedScheduleSave`) — 저장 트랜잭션이 같은 코드로 최종 판정한다.
 */
export async function validateScheduleSaveOnServer(
  input: ScheduleSaveInput,
  send: (items: ScheduleWriteInput[]) => Promise<unknown>,
): Promise<ScheduleSaveValidation> {
  const plan = planScheduleSave(input);
  const body = await send(plan.items).catch(() => null);
  const outcome = readScheduleCheckOutcome(body, plan.items.length);
  return outcome ? describeScheduleSave(input, plan, outcome) : uncheckedScheduleSave(plan);
}

/**
 * 근무 한 건(과 근무 창이면 함께 표시할 짝)을 서버와 같은 순서·같은 함수로 화면 데이터로 판정한다.
 * 통과하면 보낼 짝·경고 표시·경고 문구를, 막히면 서버와 같은 오류 코드와 화면 문구를 돌려준다.
 */
export function validateScheduleSave(input: ScheduleSaveInput): ScheduleSaveValidation {
  const plan = planScheduleSave(input);
  const { items, partners } = plan;
  const mutatingIds = new Set(items.flatMap((entry) => (entry.id ? [entry.id] : [])));
  const existingById = new Map<string, Pick<Schedule, "clientId">>(partners.map((partner) => [partner.id, partner]));
  if (input.item.id && input.previous) existingById.set(input.item.id, input.previous);

  const passes: ScheduleWritePass[] = [];
  const annual = input.careCoachAnnualSchedules;
  const result = checkScheduleWriteBatch(items, {
    editor: input.editor,
    clients: new Map(input.clients.map((client) => [client.id, client])),
    workers: new Map(input.workers.map((worker) => [worker.id, worker])),
    existingById,
    schedules: [...input.schedules],
    coachShiftSlots: [],
    holidaySet: input.holidaySet,
    ...(input.invalidAssignment && { invalidAssignment: input.invalidAssignment }),
    // 읽은 풀은 시작일의 해 기준 한 벌이다 — 연말 야간의 이듬해 몫도 같은 풀로 본다(이듬해 1/1 이후 근무는 서버가 본다).
    careCoachAnnualPool: (_year, clientId) => annual === null
      ? null
      : annual.filter((schedule) => schedule.clientId === clientId && !mutatingIds.has(schedule.id)),
  }, (entry, pass, index) => {
    passes[index] = pass;
    return plannedSchedule(entry, pass, index);
  });
  return describeScheduleSave(input, plan, scheduleCheckOutcome(result, passes));
}
