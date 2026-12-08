// src/domain/schedule/bulkSchedulePlan.ts
// 달력에서 여러 날짜를 골라 한 번에 만들거나 고칠 때의 계획 —
// "무엇이 들어가고 무엇이 왜 빠지는지"를 저장 전에 확정한다.
//
// 엑셀에서 여러 셀을 고르고 같은 값을 넣는 동작을 근무표로 옮긴 것이다. 한 건이라도 막히면
// 전체를 취소하는 대신 **그 날짜만 건너뛴다** — 20일을 골랐는데 하루가 겹쳐서 아무것도
// 저장되지 않으면 사용자는 무엇을 고쳐야 할지 알 수 없다(패턴 적용도 같은 규칙이다).
//
// 한 건마다 **서버 저장 판정(`checkScheduleWrite`)을 그대로** 돌린다(3-2 · A2-007) — 화면이 가진 데이터(검증 조회 결과·
// 대상자·인력 목록)로, 서버가 받는 순서(날짜 → 시작 시각)대로. 통과한 근무는 다음 근무의 겹침·한도 누계에 들어간다.
// 예전에는 겹침·시니어 한도만 따로 봐서 2인 동시 지원 표시를 잃었고(짝 근무가 늘 "충돌"), 담당 아닌 인력·대상자는
// 그대로 보내 배치 전체가 서버에서 거부됐다. 서버는 여전히 마지막 방어선이다(화면이 읽지 못한 근무까지 본다).
//
// 화면이 모르는 것: 겸직의 주거코치 근무, 돌봄코치 연간 누계(읽지 않는다 — 넘침은 서버가 판정한다).
import { softDailyLimitHitOf, type SoftDailyLimitHit } from "@/domain/schedule/dailyLimitWarning";
import { checkScheduleWrite, type ScheduleWriteFailure, type ScheduleWritePass } from "@/domain/schedule/scheduleWriteCheck";
import { newScheduleWriteInput, resavedScheduleWriteInput } from "@/domain/schedule/scheduleWriteInput";
import { allowsPairSupport } from "@/domain/service/serviceRegistry";
import type { Client, Schedule, ScheduleWriteInput, Worker } from "@/types";

/** 일괄 작성·수정이 채우는 근무 내용(대상자·서비스·인력·시간·메모) */
export interface BulkScheduleTemplate {
  clientId: string;
  clientName: string;
  service: string;
  workerId: string;
  workerName: string;
  startTime: string;
  endTime: string;
  isOvernightEnd: boolean;
  note: string;
}

/**
 * 건너뛴 이유 — 화면이 그대로 문구로 쓴다.
 * - conflict: 겹침(2인 동시 지원 정원 포함) · dailyLimit: 시니어 일일 한도
 * - assignment: 담당이 아닌 인력·대상자, 사용 중지된 인력·대상자 · annualLimit: 돌봄코치 연간 한도(값이 잘못된 경우 포함)
 * - pairSupport: 2인 동시 지원 근무를 2인 지원이 없는 서비스로 바꾸려 함(근무 창에서 바꾼다)
 */
export type BulkSkipReason = "conflict" | "dailyLimit" | "assignment" | "annualLimit" | "pairSupport";

export interface BulkSkip {
  date: string;
  reason: BulkSkipReason;
}

export interface BulkPlan {
  /** 그대로 saveSchedulesBatch에 보낼 수 있는 항목(날짜 순) */
  items: ScheduleWriteInput[];
  skipped: BulkSkip[];
  /** 소프트 일일 한도(활동지원 12h·방문형 8h) 초과 — **막지 않고 알리기만** 한다. */
  softLimitHits: SoftDailyLimitHit[];
}

/** 판정에 쓰는 화면 데이터 — 근무 창(`validateScheduleSave`)이 쓰는 것과 같다. */
interface BulkWriteContext {
  /** 저장하는 사람(`scheduleWriteEditorOf`) — staff면 담당 대상자만 통과한다 */
  editor: { uid: string; role: "admin" | "staff" };
  clients: readonly Client[];
  /** 인력 목록 — 역할·사용 여부·담당을 서버처럼 본다(목록에 없으면 배정할 수 없다) */
  workers: readonly Worker[];
  /** 검증 조회로 읽은 기존 근무(같은 대상자·같은 근무자 축) */
  existingSchedules: Schedule[];
  holidaySet: Set<string>;
}

interface BulkCreatePlanInput extends BulkWriteContext {
  /** 선택한 날짜(중복 없이) */
  dates: string[];
  template: BulkScheduleTemplate;
}

/** 일괄 수정에서 바꿀 항목만 담는다 — 비어 있는 키는 문서값을 그대로 둔다. */
export interface BulkEditChanges {
  service?: string;
  workerId?: string;
  workerName?: string;
  startTime?: string;
  endTime?: string;
  isOvernightEnd?: boolean;
  note?: string;
}

interface BulkEditPlanInput extends BulkWriteContext {
  /** 고칠 근무(선택한 날짜 안에서 화면 필터로 좁힌 것) */
  targets: Schedule[];
  changes: BulkEditChanges;
}

/** 서버 오류 코드 → 건너뛴 이유. 판정에 코드가 늘면 여기서 타입 오류가 난다(빠뜨리지 않게). */
const SKIP_REASON_BY_CODE: Record<ScheduleWriteFailure["code"], BulkSkipReason> = {
  "inactive-client": "assignment",
  "invalid-assignment": "assignment",
  "unassigned-client": "assignment",
  // 근무 수정 전 대상자가 지워졌다(사회복지사) — 일괄 수정은 저장할 대상자와 같은 대상자라 1(inactive-client)이 먼저다.
  "client-not-found": "assignment",
  "schedule-overlap": "conflict",
  "pair-support-capacity-exceeded": "conflict",
  "daily-limit-exceeded": "dailyLimit",
  "invalid-client-limit": "annualLimit",
  "annual-limit-exceeded": "annualLimit",
};

/** 계획 중인 근무를 겹침·일 한도 누계에 넣기 위한 가상 문서. */
function plannedSchedule(
  id: string,
  date: string,
  template: BulkScheduleTemplate,
  hours: number,
): Schedule {
  return {
    id,
    date,
    clientId: template.clientId,
    clientName: template.clientName,
    service: template.service,
    workerId: template.workerId,
    workerName: template.workerName,
    startTime: template.startTime,
    endTime: template.endTime,
    hours,
    ...(template.isOvernightEnd && { isOvernightEnd: true }),
    note: template.note,
    createdBy: "",
    updatedBy: "",
    createdAt: "",
    updatedAt: "",
  };
}

/**
 * 한 건을 서버와 같은 함수로 판정한다. `planned`는 기존 근무 + 이 계획에서 앞서 통과한 근무다 —
 * 고치는 근무 자신(수정 전 문서)은 빼고 견준다(자기 자신과 겹친다고 판정하면 아무 수정도 못 한다).
 */
function judge(
  item: ScheduleWriteInput,
  planned: readonly Schedule[],
  context: BulkWriteContext,
): ScheduleWritePass | BulkSkipReason {
  const client = context.clients.find((entry) => entry.id === item.clientId);
  const result = checkScheduleWrite(item, {
    editor: context.editor,
    client,
    worker: context.workers.find((worker) => worker.id === item.workerId),
    // 일괄 수정은 대상자를 바꾸지 않는다 — 수정 전 대상자가 곧 지금 대상자다.
    ...(item.id && { previous: { clientId: item.clientId, client } }),
    others: item.id ? planned.filter((schedule) => schedule.id !== item.id) : planned,
    coachShiftSlots: [],
    holidaySet: context.holidaySet,
    careCoachAnnualPool: () => null,
  });
  return result.ok ? result : SKIP_REASON_BY_CODE[result.code];
}

/**
 * 선택한 날짜마다 같은 근무를 하나씩 만든다.
 * 같은 배치 안에서 앞서 계획된 근무도 겹침·한도 누계에 넣는다(하루에 두 건을 고르는 경우).
 * 새 근무라 2인 동시 지원 표시는 싣지 않는다(근무 창에서 사람이 체크한다).
 */
export function buildBulkCreatePlan(input: BulkCreatePlanInput): BulkPlan {
  const { dates, template } = input;
  const planned = [...input.existingSchedules];
  const items: ScheduleWriteInput[] = [];
  const skipped: BulkSkip[] = [];
  const softLimitHits: SoftDailyLimitHit[] = [];

  for (const date of [...new Set(dates)].sort()) {
    const item = newScheduleWriteInput(template, date);
    const verdict = judge(item, planned, input);
    if (typeof verdict === "string") {
      skipped.push({ date, reason: verdict });
      continue;
    }

    // 만들기는 하되 초과는 알린다 — 소프트 한도는 차단 조건이 아니다.
    const softHit = softDailyLimitHitOf(item, verdict.dailyLimitExcess);
    if (softHit) softLimitHits.push(softHit);

    items.push(item);
    planned.push(plannedSchedule(`planned-bulk-${date}`, date, template, verdict.work.effectiveHours));
  }

  return { items, skipped, softLimitHits };
}

/** 바꿀 항목만 문서에 덮는다 — 지정하지 않은 필드는 문서값이 남는다. 2인 동시 지원 표시는 그대로 둔다. */
function applyChanges(target: Schedule, changes: BulkEditChanges) {
  return {
    date: target.date,
    clientId: target.clientId,
    clientName: target.clientName,
    service: changes.service ?? target.service,
    workerId: changes.workerId ?? target.workerId,
    workerName: changes.workerName ?? target.workerName,
    startTime: changes.startTime ?? target.startTime,
    endTime: changes.endTime ?? target.endTime,
    isOvernightEnd: changes.isOvernightEnd ?? (target.isOvernightEnd ?? false),
    note: changes.note ?? target.note,
    ...(target.pairSupport && { pairSupport: true }),
  };
}

/** 바꿀 항목이 하나도 없으면(체크를 안 했으면) 계획을 만들지 않는다. */
export function hasBulkEditChanges(changes: BulkEditChanges): boolean {
  return Object.values(changes).some((value) => value !== undefined);
}

/**
 * 고른 근무들에 같은 값을 덮는다. 결과 항목은 문서 id를 들고 있어 저장 경로가 **수정**이 된다.
 * 값이 실제로 달라지지 않는 근무는 항목에서 뺀다 — 안 바뀐 문서까지 쓰면 감사 로그만 늘어난다.
 *
 * 2인 동시 지원(A2-007): 다시 저장하는 경로라 표시를 **그대로 싣는다** — 빠지면 짝과 겹쳐 거부되고, 짝 없는 표시는
 * 조용히 사라진다. 표시된 근무를 2인 지원이 없는 서비스(방문요양 등)로 바꾸는 변경은 **건너뛴다**(`pairSupport`).
 * 표시를 떼고 바꾸는 쪽은 사람이 체크한 예외를 일괄로 지우게 되므로, 근무 창에서 하나씩 바꾸게 한다.
 */
export function buildBulkEditPlan(input: BulkEditPlanInput): BulkPlan {
  const { targets, changes } = input;
  // 수정 결과가 서로 겹치는지도 봐야 하므로, 계획을 확정할 때마다 누계를 갱신한다.
  const planned = [...input.existingSchedules];
  const items: ScheduleWriteInput[] = [];
  const skipped: BulkSkip[] = [];
  const softLimitHits: SoftDailyLimitHit[] = [];

  const ordered = [...targets].sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
  for (const target of ordered) {
    const next = applyChanges(target, changes);
    const unchanged =
      next.service === target.service &&
      next.workerId === target.workerId &&
      next.startTime === target.startTime &&
      next.endTime === target.endTime &&
      next.isOvernightEnd === (target.isOvernightEnd ?? false) &&
      next.note === target.note;
    if (unchanged) continue;
    if (next.pairSupport && !allowsPairSupport(next.service)) {
      skipped.push({ date: target.date, reason: "pairSupport" });
      continue;
    }

    const item: ScheduleWriteInput = { id: target.id, ...resavedScheduleWriteInput(next) };
    // 수정도 한도를 넘길 수 있다(시간을 늘리거나 같은 날로 옮길 때).
    const verdict = judge(item, planned, input);
    if (typeof verdict === "string") {
      skipped.push({ date: target.date, reason: verdict });
      continue;
    }
    const softHit = softDailyLimitHitOf(item, verdict.dailyLimitExcess);
    if (softHit) softLimitHits.push(softHit);

    items.push(item);
    // 갱신된 값으로 누계를 교체한다 — 옛 값이 남으면 뒤 건이 자기 형제와 겹친다고 오판한다.
    const index = planned.findIndex((s) => s.id === target.id);
    const updated: Schedule = { ...target, ...next, hours: verdict.work.effectiveHours };
    if (index >= 0) planned[index] = updated;
    else planned.push(updated);
  }

  return { items, skipped, softLimitHits };
}
