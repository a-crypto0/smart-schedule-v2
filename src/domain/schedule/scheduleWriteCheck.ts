// src/domain/schedule/scheduleWriteCheck.ts
// 근무 저장 판정의 정본 — 근무 한 건을 저장해도 되는지, 된다면 그 근무의 계산값(시간·가산·일일 한도 경고).
//
// 서버 저장(`/api/schedules` POST)이 첫 소비처다(3-2 · B1 3-A). 라우트에 인라인으로 있던 항목 판정을 그대로 옮겼다 —
// 오류 코드와 순서가 같다(`server/routes/schedules.saveRules.test.ts`가 실제 라우트로 고정한다). 근무 창·끌기는
// `scheduleSaveValidation.ts`(`validateScheduleSave`)로 같은 함수를 화면이 가진 데이터로 돌린다 — 화면이 판정을 따로 쓰면
// 결과와 문구가 서버와 갈라진다(A5-052). 일괄 작성·수정(`bulkSchedulePlan.ts`)도 근무마다 이 함수를 그대로 부른다.
// 지난달 복사·CSV·패턴·바우처 채우기·자동 생성은 겹침·일일 한도·연간 한도를 같은 부품
// (`checkWorkerOverlap`·`checkClientOverlap`·`findDailyLimitExcess`·`findCareCoachAnnualOverflow`)으로 본다.
//
// 판정 순서(앞의 것이 먼저 걸린다):
//  1. 대상자 — 활성이어야 한다(문서가 없어도) → `inactive-client`
//  2. 인력 — 공백이 아니면 문서·지원인력 역할·활성·그 대상자 담당 → `invalid-assignment`
//  3. staff 담당 — 저장할 대상자, 수정이면 수정 전 대상자도 → `unassigned-client`. 수정 전 대상자가 지워졌거나(비활성) 없으면
//     `client-not-found` — 사회복지사에게 지운 대상자는 없는 대상자다(담당 여부보다 먼저, 사용자 결정 2026-11-25)
//  4. 인력 축 겹침 — 다른 근무 + 본인의 주거코치 근무(겸직) → `schedule-overlap` (공백은 `checkWorkerOverlap`이 건너뛴다)
//  5. 대상자 축 겹침 — 2인 동시 지원 예외와 같은 순간 정원(2명) → `schedule-overlap` / `pair-support-capacity-exceeded`
//  6. 일일 한도 — `findDailyLimitExcess`(공백 제외·합산 축 `matchesDailyLimitScope`): 하드(시니어)면 `daily-limit-exceeded`, 아니면 경고
//  7. 돌봄코치 연간 한도 — 형식이 틀리면 `invalid-client-limit`, 넘는 해가 있으면 `annual-limit-exceeded`
//
// 시나리오(what-if) 편집만 2를 막지 않고 경고로 바꾼 뒤 3~7을 그대로 잇는다(`invalidAssignment: "warn"` — 사용자 결정 2026-11-18).
// 서버 라우트는 이 값을 넘기지 않는다 — 요청 본문으로 바꿀 수 없고, server/에서 쓰지 못하게 `server/routes/schedules.saveRules.test.ts`가 막는다.
//
// 판정만 한다 — 무엇을 읽을지(조회 범위)는 호출부가 정한다. 서버는 같은 근무자·같은 대상자 축의 D±2일을 읽는다(`docs/구동흐름도.md` §1).
import { isClientAssignedTo, staffClientMutationError } from "@/domain/access/permissions";
import type { ApiErrorCode } from "@/domain/shared/apiErrorCodes";
import { hasRole } from "@/domain/access/roles";
import {
  type CareCoachAnnualOverflow,
  careCoachAnnualOverflowInYear,
  resolveCareCoachAnnualLimit,
  scheduleAttributedYears,
} from "@/domain/schedule/careCoachLimit";
import { findDailyLimitExcess, type DailyLimitExcess } from "@/domain/schedule/dailyLimit";
import { checkClientOverlap, checkWorkerOverlap, type TimeSlot } from "@/domain/schedule/overlap";
import { isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import { calcWork, type WorkCalcResult } from "@/domain/schedule/workCalculation";
import type { Client, Schedule, ScheduleWriteInput, UserRole } from "@/types";
import { hasAnnualLimit } from "@/domain/service/serviceRegistry";

/** 저장하는 사람 — 서버가 정규화한 편집자 역할(admin이 staff보다 우선). */
interface ScheduleWriteEditor {
  uid: string;
  role: "admin" | "staff";
}

/** 판정에 쓰는 인력 문서(`users/{uid}`)의 일부. */
interface ScheduleWriteWorker {
  role?: UserRole | null;
  roles?: UserRole[] | null;
  isActive?: boolean;
}

/** 견줄 근무 — 저장된 근무든 같은 요청에서 앞서 통과한 근무든 이 필드면 된다. */
type ScheduleWriteNeighbor = Pick<
  Schedule,
  "id" | "date" | "startTime" | "endTime" | "isOvernightEnd" | "workerId" | "clientId" | "service" | "pairSupport" | "hours"
>;

export interface ScheduleWriteCheckContext {
  editor: ScheduleWriteEditor;
  /** 저장할 대상자 문서 — 없으면 undefined */
  client: Client | undefined;
  /** 근무자 문서 — 없으면 undefined(공백이면 보지 않는다) */
  worker: ScheduleWriteWorker | undefined;
  /** 수정이면 수정 전 문서의 대상자 — staff는 옮기기 전 대상자도 담당이어야 한다. 새 근무면 넣지 않는다 */
  previous?: { clientId: string; client: Client | undefined };
  /** 견줄 근무 — 같은 근무자·같은 대상자 축. 이 항목(수정 전 문서)은 **뺀** 목록이다 */
  others: readonly ScheduleWriteNeighbor[];
  /** 같은 사람의 주거코치 실제 근무(겸직) — 인력 축 겹침에만 쓴다 */
  coachShiftSlots: readonly TimeSlot[];
  holidaySet: Set<string>;
  /**
   * 그 해(`YYYY`) 이 대상자의 돌봄코치 연간 누계 풀 — 이 요청이 고치는 근무는 뺀 것.
   * null = 화면이 그 해 누계를 읽지 않았다 — 한도 값 형식만 보고 넘침은 서버가 판정한다(끌기 이동). 서버는 늘 배열을 준다.
   */
  careCoachAnnualPool(year: string): readonly ScheduleWriteNeighbor[] | null;
  /**
   * 배정할 수 없는 인력(판정 2)을 어떻게 다룰지 — 없거나 "block"이면 막는다(서버·실제 근무표).
   * "warn"은 시나리오 편집만 쓴다: 통과 결과에 `assignmentIssue`로 이유를 싣고 뒤 판정(staff 담당·겹침·한도)을 그대로 잇는다.
   */
  invalidAssignment?: "block" | "warn";
}

/** 배정할 수 없는 이유 — 인력 문서 없음 · 지원인력 역할 없음 · 사용 중지 · 그 대상자의 담당 아님. */
export type InvalidAssignmentReason = "worker-missing" | "not-worker" | "worker-inactive" | "not-assigned";

type Failure<Code extends ApiErrorCode, Details> = { ok: false; code: Code; details: Details };

/** 저장을 막는 판정 — `code`는 서버 오류 코드 그대로(화면 문구는 `scheduleErrorMessage`가 코드로 만든다). */
export type ScheduleWriteFailure =
  | Failure<"inactive-client", { clientId: string }>
  | Failure<"invalid-assignment", { workerId: string; reason: InvalidAssignmentReason }>
  | Failure<"unassigned-client", { clientId: string }>
  | Failure<"client-not-found", { clientId: string }>
  | Failure<"schedule-overlap", { axis: "worker" | "client"; message: string }>
  | Failure<"pair-support-capacity-exceeded", { message: string }>
  | Failure<"daily-limit-exceeded", { limitHours: number; usedHours: number; addedHours: number }>
  | Failure<"invalid-client-limit", { clientId: string }>
  | Failure<"annual-limit-exceeded", CareCoachAnnualOverflow & { limitHours: number }>;

export interface ScheduleWritePass {
  ok: true;
  /** 저장할 대상자(활성 확인을 마친 문서) */
  client: Client;
  /** 서버가 저장할 계산값 — 활동지원·자부담 가산은 같은 근무자·같은 날 재배분이 다시 정한다 */
  work: WorkCalcResult;
  /** 소프트 일일 한도를 넘었다 — 저장은 하고 근무에 표시만 한다 */
  hasWarning: boolean;
  /** 넘은 소프트 일일 한도의 세부(화면 경고 문구용) — 넘지 않았으면 null */
  dailyLimitExcess: DailyLimitExcess | null;
  /** `invalidAssignment: "warn"`(시나리오 편집)에서만 — 막지 않은 배정 불가 이유. 막는 모드에서는 늘 없다 */
  assignmentIssue?: { workerId: string; reason: InvalidAssignmentReason };
}

function fail<F extends ScheduleWriteFailure>(code: F["code"], details: F["details"]): F {
  return { ok: false, code, details } as F;
}

/** 저장할 수 있는 대상자 — 활성인 문서만. 지운(비활성) 대상자·없는 대상자에는 근무를 저장하지 않는다. */
export function isSchedulableClient(client: Client | undefined): client is Client {
  return client?.isActive === true;
}

/** 겹침 판정용 슬롯 — 자정 넘김·2인 지원 표시는 없으면 false로 둔다(서버가 쓰던 변환 그대로). */
function toWriteSlot(schedule: Omit<ScheduleWriteNeighbor, "id" | "hours"> & { id?: string }): TimeSlot {
  return {
    date: schedule.date,
    startTime: schedule.startTime,
    endTime: schedule.endTime,
    isOvernightEnd: schedule.isOvernightEnd ?? false,
    workerId: schedule.workerId,
    clientId: schedule.clientId,
    service: schedule.service,
    id: schedule.id,
    pairSupport: schedule.pairSupport === true,
  };
}

/**
 * 이 인력을 이 대상자 근무에 배정할 수 없는 이유(판정 2) — 공백(미배정)은 실제 인력이 없어 보지 않는다(null).
 * 시나리오 반영 확인(`findPromoteAssignmentIssues`)도 서버가 막을 근무를 미리 세려고 같은 함수를 쓴다.
 */
export function scheduleAssignmentIssue(
  item: Pick<ScheduleWriteInput, "workerId">,
  client: Pick<Client, "assignedStaffIds">,
  worker: ScheduleWriteWorker | undefined,
): InvalidAssignmentReason | null {
  if (isVacantWorkerId(item.workerId)) return null;
  if (!worker) return "worker-missing";
  if (!hasRole(worker, "worker")) return "not-worker";
  if (!worker.isActive) return "worker-inactive";
  if (!client.assignedStaffIds?.includes(item.workerId)) return "not-assigned";
  return null;
}

/** 근무 한 건의 저장 판정. 같은 요청의 여러 건은 `checkScheduleWriteBatch`가 순서대로 부른다. */
export function checkScheduleWrite(
  item: ScheduleWriteInput,
  context: ScheduleWriteCheckContext,
): ScheduleWritePass | ScheduleWriteFailure {
  const { client, editor, previous } = context;
  // 사회복지사의 범위(저장할 대상자·수정 전 대상자의 담당)를 대상자 상태·인력 배정보다 **먼저** 본다 — 범위 밖 대상자 id로 그 대상자가
  // 활성인지, 인력이 그 대상자의 담당인지 알 수 없게(사전 판정은 이유까지 준다 — 설계 D3-05).
  const previousError = editor.role === "staff" && previous ? staffClientMutationError(editor, previous.client) : null;
  if (editor.role === "staff") {
    if (!client || !isClientAssignedTo(client, editor.uid)) return fail("unassigned-client", { clientId: item.clientId });
    if (previousError === "unassigned-client") return fail(previousError, { clientId: previous!.clientId });
  }
  // 범위 안에서는 예전 순서 그대로 — 지운 대상자**에게** 저장(그 대상자 그대로 고치기 포함)은 누구나 `inactive-client`, 그다음 인력 배정,
  // 그다음 수정 전 대상자가 지운 대상자면 `client-not-found`(사용자 결정 2026-11-25).
  if (!isSchedulableClient(client)) return fail("inactive-client", { clientId: item.clientId });
  // 공백(미배정) 근무는 실제 근무자가 없으므로 근무자 존재/역할/배정 검증을 건너뛴다.
  const assignmentReason = scheduleAssignmentIssue(item, client, context.worker);
  if (assignmentReason && context.invalidAssignment !== "warn") {
    return fail("invalid-assignment", { workerId: item.workerId, reason: assignmentReason });
  }
  if (previousError) return fail(previousError, { clientId: previous!.clientId });

  const slot = toWriteSlot(item);
  const slots = context.others.map(toWriteSlot);
  // 지원인력 시간 겹침은 다른 근무 + 본인의 주거코치 근무까지 함께 검사한다.
  // 공백(미배정)은 실제 근무자가 없어 근무자 겹침 대상이 아니다 — `checkWorkerOverlap`이 건너뛴다(공백끼리 겹쳐도 무방).
  const workerOverlap = checkWorkerOverlap(slot, [...slots, ...context.coachShiftSlots]);
  if (workerOverlap.hasOverlap) return fail("schedule-overlap", { axis: "worker", message: workerOverlap.message });
  // 대상자 축 — 2인 동시 지원은 짝 **둘 다** 표시돼 있어야 열린다. 항목은 순서대로 판정되므로
  // 근무 창은 짝 근무의 표시 추가를 먼저, 새 근무를 나중에 보낸다.
  const clientOverlap = checkClientOverlap(slot, slots);
  if (clientOverlap.hasOverlap) {
    return clientOverlap.reason === "pair-support-full"
      ? fail("pair-support-capacity-exceeded", { message: clientOverlap.message })
      : fail("schedule-overlap", { axis: "client", message: clientOverlap.message });
  }

  const work = calcWork({
    date: item.date,
    startTime: item.startTime,
    endTime: item.endTime,
    service: item.service,
    isOvernightEnd: item.isOvernightEnd ?? false,
    splitBonusAtMidnight: client.splitBonusAtMidnight === true,
  }, context.holidaySet);
  // 일일 한도 — 공백(미배정)은 건너뛴다. 기관 서비스는 대상자별 합산이라 공백이어도 의미가 있지만,
  // 공백 근무는 인력이 정해지기 전 임시 칸이므로 기존대로 한도 검사를 건너뛴다(`findDailyLimitExcess`).
  const dailyLimitExcess = findDailyLimitExcess(item, work.effectiveHours, context.others);
  if (dailyLimitExcess?.hard) {
    const { limitHours, usedHours, addedHours } = dailyLimitExcess;
    return fail("daily-limit-exceeded", { limitHours, usedHours, addedHours });
  }
  const hasWarning = dailyLimitExcess !== null;
  // (하드면 위에서 막혔으니 여기 남은 넘침은 소프트다.)
  if (hasAnnualLimit(item.service)) {
    // 숫자가 아니거나 음수인 한도는 건너뛰지 않고 거부한다.
    const annualLimit = resolveCareCoachAnnualLimit(client);
    if (annualLimit === null) return fail("invalid-client-limit", { clientId: item.clientId });
    const candidate = {
      clientId: item.clientId,
      service: item.service,
      date: item.date,
      startTime: item.startTime,
      endTime: item.endTime,
      isOvernightEnd: item.isOvernightEnd ?? false,
      hours: work.effectiveHours,
    };
    // 해마다 그 해의 풀로 판정한다(근무 창·끌기 복사·지난달 복사도 같은 식 — careCoachLimit).
    for (const year of scheduleAttributedYears(candidate)) {
      const pool = context.careCoachAnnualPool(year);
      if (pool === null) continue;
      const overflow = careCoachAnnualOverflowInYear(candidate, year, pool, annualLimit);
      if (overflow) return fail("annual-limit-exceeded", { ...overflow, limitHours: annualLimit });
    }
  }
  const assignmentIssue = assignmentReason ? { workerId: item.workerId, reason: assignmentReason } : null;
  return { ok: true, client, work, hasWarning, dailyLimitExcess, ...(assignmentIssue && { assignmentIssue }) };
}

export interface ScheduleWriteBatchContext {
  editor: ScheduleWriteEditor;
  /** 항목·수정 전 문서가 가리키는 대상자 문서 */
  clients: ReadonlyMap<string, Client>;
  /** 항목이 가리키는 근무자 문서(없는 문서는 undefined) */
  workers: ReadonlyMap<string, ScheduleWriteWorker | undefined>;
  /** 이 요청이 고치는 근무의 수정 전 문서 */
  existingById: ReadonlyMap<string, Pick<Schedule, "clientId">>;
  /** 견줄 저장된 근무 — 같은 근무자·같은 대상자 축(고치는 근무 포함, 조회 순서 그대로) */
  schedules: readonly Schedule[];
  coachShiftSlots: readonly TimeSlot[];
  holidaySet: Set<string>;
  /** 그 해·대상자의 저장된 돌봄코치 연간 풀 — 이 요청이 고치는 근무는 **모두** 뺀 것(요청 순서와 무관). null = 읽지 않았다 */
  careCoachAnnualPool(year: string, clientId: string): readonly Schedule[] | null;
  /** 항목마다 `checkScheduleWrite`에 그대로 넘긴다 — "warn"은 시나리오 편집만(서버는 넘기지 않는다) */
  invalidAssignment?: "block" | "warn";
}

export type ScheduleWriteBatchResult =
  | { ok: true; planned: Schedule[] }
  | (ScheduleWriteFailure & { index: number });

/**
 * 같은 요청의 근무를 **순서대로** 판정한다 — 통과한 근무는 저장될 모양(`toPlanned`의 반환값)으로 다음 항목의 풀에 들어가고,
 * 고치는 근무의 수정 전 문서는 그 항목 차례에 풀에서 빠진다(그래서 옮기는 근무를 먼저 보내야 옛 자리와 겹치지 않는다).
 * 첫 실패에서 멈추고 그 항목의 순번을 함께 돌려준다.
 *
 * `planned`는 견줄 근무 + 통과한 근무 전체다 — 서버는 이것으로 가산을 재배분한다(`reallocateTypeASiblings`).
 */
export function checkScheduleWriteBatch(
  items: readonly ScheduleWriteInput[],
  context: ScheduleWriteBatchContext,
  toPlanned: (item: ScheduleWriteInput, pass: ScheduleWritePass, index: number) => Schedule,
): ScheduleWriteBatchResult {
  let planned = [...context.schedules];
  // 앞서 통과한 돌봄코치 근무 — 해·대상자마다 저장된 풀 뒤에 붙는다.
  const annualAdded = new Map<string, Schedule[]>();
  const annualKey = (year: string, clientId: string) => JSON.stringify([year, clientId]);

  for (const [index, item] of items.entries()) {
    const existing = item.id ? context.existingById.get(item.id) : undefined;
    planned = planned.filter((schedule) => schedule.id !== item.id);
    const check = checkScheduleWrite(item, {
      editor: context.editor,
      client: context.clients.get(item.clientId),
      worker: context.workers.get(item.workerId),
      ...(existing && { previous: { clientId: existing.clientId, client: context.clients.get(existing.clientId) } }),
      others: planned,
      coachShiftSlots: context.coachShiftSlots,
      holidaySet: context.holidaySet,
      ...(context.invalidAssignment && { invalidAssignment: context.invalidAssignment }),
      careCoachAnnualPool: (year) => {
        const stored = context.careCoachAnnualPool(year, item.clientId);
        return stored === null ? null : [...stored, ...(annualAdded.get(annualKey(year, item.clientId)) ?? [])];
      },
    });
    if (!check.ok) return { ...check, index };

    const schedule = toPlanned(item, check, index);
    planned.push(schedule);
    if (hasAnnualLimit(item.service)) {
      for (const year of scheduleAttributedYears(schedule)) {
        const key = annualKey(year, item.clientId);
        annualAdded.set(key, [...(annualAdded.get(key) ?? []), schedule]);
      }
    }
  }
  return { ok: true, planned };
}
