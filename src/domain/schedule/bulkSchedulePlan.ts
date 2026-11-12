// src/domain/schedule/bulkSchedulePlan.ts
// 달력에서 여러 날짜를 골라 한 번에 만들거나 고칠 때의 계획 —
// "무엇이 들어가고 무엇이 왜 빠지는지"를 저장 전에 확정한다.
//
// 엑셀에서 여러 셀을 고르고 같은 값을 넣는 동작을 근무표로 옮긴 것이다. 한 건이라도 막히면
// 전체를 취소하는 대신 **그 날짜만 건너뛴다** — 20일을 골랐는데 하루가 겹쳐서 아무것도
// 저장되지 않으면 사용자는 무엇을 고쳐야 할지 알 수 없다(패턴 적용도 같은 규칙이다).
//
// 서버는 여전히 마지막 방어선이다(/api/schedules가 겹침·한도를 다시 검증한다).
// 여기서 걸러내는 것은 "보내기 전에 확실히 거부될 것"뿐이다.
import { checkClientOverlap, checkWorkerOverlap, type TimeSlot } from "@/domain/schedule/overlap";
import { carryPairSupport } from "@/domain/schedule/pairSupport";
import {
  checkSoftDailyLimit,
  type SoftDailyLimitHit,
} from "@/domain/schedule/dailyLimitWarning";
import {
  calcWork,
  carryBreak,
  getDailyLimitHours,
  isDailyLimitHard,
  matchesDailyLimitScope,
} from "@/domain/schedule/workCalculation";
import type { Schedule, ScheduleWriteInput } from "@/types";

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

/** 건너뛴 이유 — 화면이 그대로 문구로 쓴다. */
export type BulkSkipReason = "conflict" | "dailyLimit";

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

export interface BulkCreatePlanInput {
  /** 선택한 날짜(중복 없이) */
  dates: string[];
  template: BulkScheduleTemplate;
  /** 검증 조회로 읽은 기존 근무 */
  existingSchedules: Schedule[];
  holidaySet: Set<string>;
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

export interface BulkEditPlanInput {
  /** 고칠 근무(선택한 날짜 안에서 화면 필터로 좁힌 것) */
  targets: Schedule[];
  changes: BulkEditChanges;
  existingSchedules: Schedule[];
  holidaySet: Set<string>;
}

function toSlot(s: { date: string; startTime: string; endTime: string; isOvernightEnd?: boolean; workerId: string; clientId: string; service: string; id?: string; pairSupport?: boolean }): TimeSlot {
  return {
    // 2인 동시 지원 표시 — 빠지면 짝이 있는 근무가 늘 "겹침"으로 판정된다(서버와 같은 판정).
    pairSupport: s.pairSupport === true,
    date: s.date,
    startTime: s.startTime,
    endTime: s.endTime,
    isOvernightEnd: s.isOvernightEnd,
    workerId: s.workerId,
    clientId: s.clientId,
    service: s.service,
    id: s.id,
  };
}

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
 * 한 건이 들어갈 수 있는지 — 겹침과 시니어 일 3h 하드 한도만 본다.
 * `excludeId`는 수정 대상 자신이다(자기 자신과 겹친다고 판정하면 아무 수정도 못 한다).
 */
function findSkipReason(
  candidate: { date: string; startTime: string; endTime: string; isOvernightEnd: boolean; workerId: string; clientId: string; service: string; pairSupport?: boolean },
  effectiveHours: number,
  planned: Schedule[],
  excludeId?: string,
): BulkSkipReason | null {
  const others = excludeId ? planned.filter((s) => s.id !== excludeId) : planned;
  const slots = others.map(toSlot);
  const slot = toSlot(candidate);
  if (checkWorkerOverlap(slot, slots).hasOverlap || checkClientOverlap(slot, slots).hasOverlap) {
    return "conflict";
  }

  const dailyLimit = getDailyLimitHours(candidate.service);
  if (dailyLimit !== undefined && isDailyLimitHard(candidate.service)) {
    const sameDayHours = others
      .filter((schedule) => matchesDailyLimitScope(candidate, schedule))
      .reduce((sum, schedule) => sum + (schedule.hours ?? 0), 0);
    if (sameDayHours + effectiveHours > dailyLimit) return "dailyLimit";
  }
  return null;
}

/**
 * 선택한 날짜마다 같은 근무를 하나씩 만든다.
 * 같은 배치 안에서 앞서 계획된 근무도 겹침·한도 누계에 넣는다(하루에 두 건을 고르는 경우).
 */
export function buildBulkCreatePlan({
  dates,
  template,
  existingSchedules,
  holidaySet,
}: BulkCreatePlanInput): BulkPlan {
  const planned = [...existingSchedules];
  const items: ScheduleWriteInput[] = [];
  const skipped: BulkSkip[] = [];
  const softLimitHits: SoftDailyLimitHit[] = [];

  for (const date of [...new Set(dates)].sort()) {
    const calc = calcWork(
      {
        date,
        startTime: template.startTime,
        endTime: template.endTime,
        service: template.service,
        isOvernightEnd: template.isOvernightEnd,
      },
      holidaySet,
    );
    const candidate = { date, ...template };
    const reason = findSkipReason(candidate, calc.effectiveHours, planned);
    if (reason) {
      skipped.push({ date, reason });
      continue;
    }

    // 만들기는 하되 초과는 알린다 — 소프트 한도는 차단 조건이 아니다.
    const softHit = checkSoftDailyLimit(candidate, calc.effectiveHours, planned);
    if (softHit) softLimitHits.push(softHit);

    items.push({
      date,
      clientId: template.clientId,
      service: template.service,
      workerId: template.workerId,
      startTime: template.startTime,
      endTime: template.endTime,
      note: template.note,
      ...(template.isOvernightEnd && { isOvernightEnd: true }),
    });
    planned.push(plannedSchedule(`planned-bulk-${date}`, date, template, calc.effectiveHours));
  }

  return { items, skipped, softLimitHits };
}

/** 바꿀 항목만 문서에 덮는다 — 지정하지 않은 필드는 문서값이 남는다. */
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
  };
}

/** 바꿀 항목이 하나도 없으면(체크를 안 했으면) 계획을 만들지 않는다. */
export function hasBulkEditChanges(changes: BulkEditChanges): boolean {
  return Object.values(changes).some((value) => value !== undefined);
}

/**
 * 고른 근무들에 같은 값을 덮는다. 결과 항목은 문서 id를 들고 있어 저장 경로가 **수정**이 된다.
 * 값이 실제로 달라지지 않는 근무는 항목에서 뺀다 — 안 바뀐 문서까지 쓰면 감사 로그만 늘어난다.
 */
export function buildBulkEditPlan({
  targets,
  changes,
  existingSchedules,
  holidaySet,
}: BulkEditPlanInput): BulkPlan {
  // 수정 결과가 서로 겹치는지도 봐야 하므로, 계획을 확정할 때마다 누계를 갱신한다.
  const planned = [...existingSchedules];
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

    // 지정 휴게는 바뀐 시간·서비스 안에 여전히 들어갈 때만 남긴다(아니면 법정 휴게만).
    // 빠뜨리면 서버가 문서를 통째로 다시 써 휴게가 사라지고 실근무가 늘어난다.
    const breakFields = carryBreak(target, next);
    // 2인 동시 지원도 다시 저장하는 경로라 싣는다(바꾼 서비스가 허용할 때만).
    const pairFields = carryPairSupport(target, next.service);
    const calc = calcWork(
      {
        date: next.date,
        startTime: next.startTime,
        endTime: next.endTime,
        service: next.service,
        isOvernightEnd: next.isOvernightEnd,
        ...breakFields,
      },
      holidaySet,
    );
    const reason = findSkipReason({ ...next, ...pairFields }, calc.effectiveHours, planned, target.id);
    if (reason) {
      skipped.push({ date: target.date, reason });
      continue;
    }

    // 수정도 한도를 넘길 수 있다(시간을 늘리거나 같은 날로 옮길 때).
    const softHit = checkSoftDailyLimit(next, calc.effectiveHours, planned, target.id);
    if (softHit) softLimitHits.push(softHit);

    items.push({
      id: target.id,
      date: next.date,
      clientId: next.clientId,
      service: next.service,
      workerId: next.workerId,
      startTime: next.startTime,
      endTime: next.endTime,
      note: next.note,
      ...(next.isOvernightEnd && { isOvernightEnd: true }),
      ...pairFields,
      ...breakFields,
    });
    // 갱신된 값으로 누계를 교체한다 — 옛 값이 남으면 뒤 건이 자기 형제와 겹친다고 오판한다.
    const index = planned.findIndex((s) => s.id === target.id);
    const updated: Schedule = {
      ...target, ...next, hours: calc.effectiveHours,
      breakStart: breakFields.breakStart, breakEnd: breakFields.breakEnd,
      pairSupport: pairFields.pairSupport,
    };
    if (index >= 0) planned[index] = updated;
    else planned.push(updated);
  }

  return { items, skipped, softLimitHits };
}
