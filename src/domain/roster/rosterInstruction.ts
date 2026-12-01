// src/domain/roster/rosterInstruction.ts
import { isValidDateSpec, type DateSpec } from "@/domain/availability/relativeDate";
import { isValidTimeString } from "@/domain/availability/availability";
import { toMinutes } from "@/domain/schedule/timeMath";
import { SERVICE_NAMES } from "@/domain/service/serviceRegistry";
import { candidatesMentionedIn, type AiCandidate } from "@/domain/shared/aiCandidates";

export const MAX_ROSTER_INPUT_LENGTH = 2000;
const MAX_ROSTER_INSTRUCTIONS = 10;
const ROSTER_TOOL_NAME = "record_roster_instructions";

export interface RosterInstruction {
  clientId: string;
  workerId: string | null;
  service: string;
  dates: DateSpec[];
  action: "add" | "extend" | "setTime" | "remove";
  startTime: string | null;
  endTime: string | null;
  extraMinutes: number | null;
  sourceText: string;
}

export interface RosterInstructionResult {
  instructions: RosterInstruction[];
  clarification: string;
}

export interface RosterInstructionInput {
  text: string;
  year: number;
  month: number;
  clients: Array<{ id: string; name: string }>;
  workers: Array<{ id: string; name: string }>;
}

/** 한 요청에 고를 수 있는 대상자 수 — 화면은 고른 대상자 전부를 서버로 보내고, 서버가 Gemini로 보낼 사람을 고른다. */
export const MAX_ROSTER_CLIENTS = 30;

/** 대상자를 여럿 골랐는데 요청 글에 대상자 이름이 없을 때 묻는 말 — 이때는 Gemini를 부르지 않는다. */
export const ROSTER_CLIENT_NAME_REQUIRED = "대상자를 여러 명 골랐습니다. 어느 분의 근무인지 요청 글에 대상자 이름을 적어 주세요.";

/**
 * 대상자 이름이 아닌 일 낱말 — 성을 뺀 이름으로 찾을 때 글에서 지운다(성명은 그대로 찾는다).
 * '지원'은 흔한 이름인데 '활동지원'·'지원인력'·'2인 지원'에도 들어 있어, 이름이 안 나온 요청이 김지원 님으로 걸렸다.
 */
const NOT_CLIENT_NAMES: readonly string[] = [...SERVICE_NAMES, "지원인력", "2인 지원", "동시 지원", "지원 시간"];

/**
 * Gemini로 보낼 대상자(사용자 결정 2026-11-30). 한 명만 골랐으면 그 사람을 보낸다 — 글에 이름이 없어도 누구인지 분명하다.
 * 여럿 골랐으면 요청 글에 이름이 나온 사람만 보낸다(지원인력과 같은 `candidatesMentionedIn` — 일 낱말 속 글자는 빼고 찾는다).
 * 대상자 이름이 가장 민감하다. 빈 배열이면 보내지 않고 이름을 묻는다(`ROSTER_CLIENT_NAME_REQUIRED`).
 * `clients`는 고른 대상자 전부다 — 화면은 미리 묻는 데, 서버는 보낼 명단을 정하는 데 같은 함수를 쓴다.
 */
export function rosterClientsToSend<T extends AiCandidate>(text: string, clients: readonly T[]): T[] {
  return clients.length === 1 ? [...clients] : candidatesMentionedIn(text, clients, NOT_CLIENT_NAMES);
}

const dateSchema = {
  anyOf: [
    { type: "object", properties: { kind: { const: "day" }, day: { type: "integer", minimum: 1, maximum: 31 } }, required: ["kind", "day"], additionalProperties: false },
    { type: "object", properties: { kind: { const: "dayRange" }, fromDay: { type: "integer", minimum: 1, maximum: 31 }, toDay: { type: "integer", minimum: 1, maximum: 31 } }, required: ["kind", "fromDay", "toDay"], additionalProperties: false },
    { type: "object", properties: { kind: { const: "everyWeekday" }, weekday: { type: "integer", minimum: 0, maximum: 6 } }, required: ["kind", "weekday"], additionalProperties: false },
    { type: "object", properties: { kind: { const: "nthWeekday" }, nth: { type: "integer", enum: [-1, 1, 2, 3, 4, 5] }, weekday: { type: "integer", minimum: 0, maximum: 6 } }, required: ["kind", "nth", "weekday"], additionalProperties: false },
  ],
};

export const ROSTER_TOOL_SCHEMA = {
  name: ROSTER_TOOL_NAME,
  description: "근무표 조정 요청을 날짜 표현과 작업으로 옮긴다. 필요한 정보가 부족하면 지시를 생성하지 않고 clarification으로 질문한다.",
  input_schema: {
    type: "object" as const,
    properties: {
      instructions: {
        type: "array", maxItems: MAX_ROSTER_INSTRUCTIONS,
        items: {
          type: "object",
          properties: {
            clientId: { type: "string" }, workerId: { type: ["string", "null"] },
            service: { type: "string", enum: SERVICE_NAMES },
            dates: { type: "array", minItems: 1, maxItems: 31, items: dateSchema },
            action: { type: "string", enum: ["add", "extend", "setTime", "remove"] },
            startTime: { type: ["string", "null"] }, endTime: { type: ["string", "null"] },
            extraMinutes: { type: ["integer", "null"] }, sourceText: { type: "string" },
          },
          required: ["clientId", "workerId", "service", "dates", "action", "startTime", "endTime", "extraMinutes", "sourceText"],
          additionalProperties: false,
        },
      },
      clarification: { type: "string" },
    },
    required: ["instructions", "clarification"],
    additionalProperties: false,
  },
};

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function validDate(value: unknown): value is DateSpec {
  if (!object(value) || !isValidDateSpec(value)) return false;
  switch (value.kind) {
    case "day": return exactKeys(value, ["kind", "day"]);
    case "dayRange": return exactKeys(value, ["kind", "fromDay", "toDay"]) && value.fromDay <= value.toDay;
    case "everyWeekday": return exactKeys(value, ["kind", "weekday"]);
    case "nthWeekday": return exactKeys(value, ["kind", "nth", "weekday"]);
  }
}

/** 잘못된 항목을 조용히 버리지 않고 전체 해석 결과를 거부한다. */
export function validateRosterInstructionResult(
  value: unknown, knownClientIds: Set<string>, knownWorkerIds: Set<string>,
): RosterInstructionResult {
  const invalid = () => { throw new Error("ai-roster-invalid-output"); };
  if (!object(value) || !exactKeys(value, ["instructions", "clarification"])) return invalid();
  if (!Array.isArray(value.instructions) || value.instructions.length > MAX_ROSTER_INSTRUCTIONS
    || typeof value.clarification !== "string" || value.clarification.length > MAX_ROSTER_INPUT_LENGTH) return invalid();
  if (value.instructions.length === 0 && value.clarification.trim() === "") return invalid();
  if (value.instructions.length > 0 && value.clarification.trim() !== "") return invalid();
  const instructions = value.instructions.map((raw): RosterInstruction => {
    if (!object(raw) || !exactKeys(raw, ["clientId", "workerId", "service", "dates", "action", "startTime", "endTime", "extraMinutes", "sourceText"])) return invalid();
    const { clientId, workerId, service, dates, action, startTime, endTime, extraMinutes, sourceText } = raw;
    if (typeof clientId !== "string" || !knownClientIds.has(clientId)
      || (workerId !== null && (typeof workerId !== "string" || !knownWorkerIds.has(workerId)))
      || typeof service !== "string" || !SERVICE_NAMES.some((name) => name === service)
      || !Array.isArray(dates) || dates.length === 0 || dates.length > 31 || !dates.every(validDate)
      || typeof sourceText !== "string" || sourceText.trim() === "" || sourceText.length > MAX_ROSTER_INPUT_LENGTH
      || !["add", "extend", "setTime", "remove"].includes(action as string)) return invalid();
    if ((startTime !== null && !isValidTimeString(startTime)) || (endTime !== null && !isValidTimeString(endTime))) return invalid();
    if (action === "add" || action === "setTime") {
      if (typeof startTime !== "string" || typeof endTime !== "string" || toMinutes(startTime) >= toMinutes(endTime) || extraMinutes !== null) return invalid();
    } else if (action === "extend") {
      if (!Number.isInteger(extraMinutes) || (extraMinutes as number) <= 0 || (extraMinutes as number) > 720 || startTime !== null || endTime !== null) return invalid();
    } else if (startTime !== null || endTime !== null || extraMinutes !== null) return invalid();
    return { clientId, workerId: workerId as string | null, service, dates: dates as DateSpec[], action: action as RosterInstruction["action"], startTime: startTime as string | null, endTime: endTime as string | null, extraMinutes: extraMinutes as number | null, sourceText };
  });
  return { instructions, clarification: value.clarification };
}
