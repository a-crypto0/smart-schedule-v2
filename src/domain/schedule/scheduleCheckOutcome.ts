// src/domain/schedule/scheduleCheckOutcome.ts
// 저장 판정 결과의 **화면용 모양** — 서버 사전 판정(`POST /api/schedules/check`, 3-4 3-b · 계획 5.3)의 응답이자, 화면 판정
// (`validateScheduleSave`)이 문구를 만들기 전에 거치는 중간 결과다.
//
// 서버 사전 판정은 사회복지사가 볼 수 없는 근무(담당 밖 대상자에 잡힌 같은 인력의 근무, 겸직 주거코치 근무)까지 읽고 판정한다. 그래서
// 응답에는 **화면 문구를 만드는 데 쓰는 값만** 싣는다 — 오류 코드, 겹친 시각(겹침 문구 — 인력 축은 시각뿐이고 대상자 축은 저장할 그 대상자의
// 근무다), 일일·연간 한도 시간, 배정할 수 없는 이유. 대상자 id·이름·메모는 싣지 않는다. 판정 세부(`ScheduleWriteFailure.details`)를 그대로
// 내보내지 않고 여기서 필드를 골라 옮긴다 — 판정 쪽에 필드가 늘어도 응답은 늘지 않는다.
// 화면 판정도 같은 모양을 거쳐 문구를 만든다(`describeScheduleSave`) — 두 길의 판정이 같으면 문구도 같다.
import type { InvalidAssignmentReason, ScheduleWriteBatchResult, ScheduleWritePass } from "@/domain/schedule/scheduleWriteCheck";

/** 막힌 이유 — 코드와 그 문구에 쓰는 값만. */
export type ScheduleCheckFailure =
  | { code: "inactive-client" | "unassigned-client" | "client-not-found" | "invalid-client-limit" }
  | { code: "invalid-assignment"; reason: InvalidAssignmentReason }
  | { code: "schedule-overlap"; axis: "worker" | "client"; message: string }
  | { code: "pair-support-capacity-exceeded"; message: string }
  | { code: "daily-limit-exceeded"; limitHours: number; usedHours: number; addedHours: number }
  | { code: "annual-limit-exceeded"; limitHours: number; remainingHours: number };

/** 소프트 일일 한도를 넘은 양 — 경고 문구용. */
interface DailyLimitAmount {
  limitHours: number;
  usedHours: number;
  addedHours: number;
}

/** 통과한 항목 하나. */
export interface ScheduleCheckItem {
  /** 소프트 일일 한도를 넘었다 — 저장은 하고 근무에 표시한다 */
  hasWarning: boolean;
  dailyLimitExcess: DailyLimitAmount | null;
  /** 시나리오 편집(`invalidAssignment: "warn"`)에서 막지 않은 배정 불가 이유 — 서버 사전 판정은 늘 없다 */
  assignmentIssue?: InvalidAssignmentReason;
}

export type ScheduleCheckOutcome =
  | { ok: true; items: ScheduleCheckItem[] }
  | { ok: false; index: number; failure: ScheduleCheckFailure };

const amount = ({ limitHours, usedHours, addedHours }: DailyLimitAmount): DailyLimitAmount => ({ limitHours, usedHours, addedHours });

function failureOf(result: Extract<ScheduleWriteBatchResult, { ok: false }>): ScheduleCheckFailure {
  switch (result.code) {
    case "invalid-assignment":
      return { code: result.code, reason: result.details.reason };
    case "schedule-overlap":
      return { code: result.code, axis: result.details.axis, message: result.details.message };
    case "pair-support-capacity-exceeded":
      return { code: result.code, message: result.details.message };
    case "daily-limit-exceeded":
      return { code: result.code, ...amount(result.details) };
    case "annual-limit-exceeded":
      return { code: result.code, limitHours: result.details.limitHours, remainingHours: result.details.remainingHours };
    default:
      return { code: result.code };
  }
}

/**
 * 판정(`checkScheduleWriteBatch`) → 화면용 모양. `passes[i]`는 i번째 항목이 통과했을 때의 결과(판정의 `toPlanned`가 받은 것)다.
 * 막히면 그 항목까지만 통과했으므로 순번과 이유만 싣는다.
 */
export function scheduleCheckOutcome(
  result: ScheduleWriteBatchResult,
  passes: readonly ScheduleWritePass[],
): ScheduleCheckOutcome {
  if (!result.ok) return { ok: false, index: result.index, failure: failureOf(result) };
  return {
    ok: true,
    items: passes.map((pass) => ({
      hasWarning: pass.hasWarning,
      dailyLimitExcess: pass.dailyLimitExcess ? amount(pass.dailyLimitExcess) : null,
      ...(pass.assignmentIssue && { assignmentIssue: pass.assignmentIssue.reason }),
    })),
  };
}

// ── 응답 읽기(화면) ─────────────────────────────────────────────────────────

const ASSIGNMENT_REASONS: readonly InvalidAssignmentReason[] = ["worker-missing", "not-worker", "worker-inactive", "not-assigned"];

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isHours = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isText = (value: unknown): value is string => typeof value === "string" && value.length > 0;

function readAmount(value: Record<string, unknown>): DailyLimitAmount | null {
  return isHours(value.limitHours) && isHours(value.usedHours) && isHours(value.addedHours) ? amount(value as unknown as DailyLimitAmount) : null;
}

function readFailure(value: unknown): ScheduleCheckFailure | null {
  if (!isRecord(value)) return null;
  switch (value.code) {
    case "inactive-client":
    case "unassigned-client":
    case "client-not-found":
    case "invalid-client-limit":
      return { code: value.code };
    case "invalid-assignment":
      return ASSIGNMENT_REASONS.includes(value.reason as InvalidAssignmentReason)
        ? { code: value.code, reason: value.reason as InvalidAssignmentReason }
        : null;
    case "schedule-overlap":
      return (value.axis === "worker" || value.axis === "client") && isText(value.message)
        ? { code: value.code, axis: value.axis, message: value.message }
        : null;
    case "pair-support-capacity-exceeded":
      return isText(value.message) ? { code: value.code, message: value.message } : null;
    case "daily-limit-exceeded": {
      const read = readAmount(value);
      return read ? { code: value.code, ...read } : null;
    }
    case "annual-limit-exceeded":
      return isHours(value.limitHours) && isHours(value.remainingHours)
        ? { code: value.code, limitHours: value.limitHours, remainingHours: value.remainingHours }
        : null;
    default:
      return null;
  }
}

function readItem(value: unknown): ScheduleCheckItem | null {
  if (!isRecord(value) || typeof value.hasWarning !== "boolean") return null;
  if (value.dailyLimitExcess === null) return { hasWarning: value.hasWarning, dailyLimitExcess: null };
  const excess = isRecord(value.dailyLimitExcess) ? readAmount(value.dailyLimitExcess) : null;
  return excess ? { hasWarning: value.hasWarning, dailyLimitExcess: excess } : null;
}

/**
 * 서버 사전 판정 응답 → 화면용 모양. 모양이 어긋나면(항목 수가 다르거나 모르는 코드 — 서버와 화면의 배포가 엇갈린 때) null —
 * 화면은 판정 없이 저장으로 넘어가고 저장 트랜잭션이 최종 판정한다. 아는 필드만 골라 새로 만든다.
 */
export function readScheduleCheckOutcome(body: unknown, itemCount: number): ScheduleCheckOutcome | null {
  if (!isRecord(body)) return null;
  if (body.ok === true) {
    if (!Array.isArray(body.items) || body.items.length !== itemCount) return null;
    const items = body.items.map(readItem);
    return items.every((item): item is ScheduleCheckItem => item !== null) ? { ok: true, items } : null;
  }
  if (body.ok !== false || !Number.isInteger(body.index) || (body.index as number) < 0 || (body.index as number) >= itemCount) return null;
  const failure = readFailure(body.failure);
  return failure ? { ok: false, index: body.index as number, failure } : null;
}
