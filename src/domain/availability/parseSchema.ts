// src/domain/availability/parseSchema.ts
// 자연어 근무 불가 해석의 **출력 계약**과 검증. 모델이 무엇을 돌려줘야 하는지, 그리고
// 돌려준 것을 어디까지 믿을지를 정한다.
//
// 설계 원칙 넷 (이 순서가 중요도 순서다):
//  ① **모델은 날짜를 계산하지 않는다.** "셋째 주 화요일"이라는 표현만 뽑고 실제 날짜는
//     relativeDate.ts가 만든다. 산술을 코드로 밀어야 정확해진다.
//  ② **모델은 이름을 확정하지 않는다.** 후보 명단을 주되, 확신이 없으면 workerId를 null로
//     두게 한다. 동명이인을 조용히 찍으면 남의 근무가 빠진다.
//  ③ **원문 문장을 함께 돌려받는다.** 검토 화면이 "이 문장 → 이 날짜"를 나란히 보여줘야
//     사람이 검증할 수 있다. 근거 없이 날짜만 나오면 확인할 방법이 없다.
//  ④ **확인 없이는 한 건도 저장하지 않는다.** 이 파일은 저장하지 않는다 — 해석만 한다.
//
// 네트워크를 모른다. fixture로 전부 테스트할 수 있다.

import { isValidTimeString, MAX_UNAVAILABLE_BLOCKS_PER_MONTH } from "@/domain/availability/availability";
import { toMinutes, MINUTES_PER_DAY } from "@/domain/schedule/timeMath";
import { isValidDateSpec, resolveDateSpecs, type DateSpec } from "@/domain/availability/relativeDate";
import type { UnavailableBlock } from "@/types";

/** 한 번에 해석할 수 있는 입력 길이. 붙여넣기 한 건이 이보다 길 이유가 없다. */
export const MAX_PARSE_INPUT_LENGTH = 4000;
/** 한 번에 돌려받을 항목 수 상한. */
const MAX_PARSED_ENTRIES = 40;
/**
 * 사유 글자 수 상한 — "병원"·"개인사정"·"교육" 같은 짧은 라벨만 받는다(B5-010).
 * 모델이 이보다 긴 사유를 주면 받지 않는다(자르지도 않는다 — 앞부분에 병명이 남을 수 있다). 검토 화면의 사유 칸도 이 길이까지다.
 */
export const MAX_PARSED_REASON_LENGTH = 20;

/**
 * 시간대의 의미.
 *   unavailable  — "15일 오후 2시에 병원" → 그 구간이 불가
 *   availableOnly — "오후만 가능" → 그 구간 **밖이** 불가 (코드가 뒤집는다)
 * 이 구분이 없으면 "오후만 가능"이 "오후 불가"로 뒤집혀 정반대 근무표가 나온다.
 */
export type TimePolarity = "unavailable" | "availableOnly";

/** 모델이 돌려주는 항목 하나. */
export interface ParsedEntry {
  /** 후보 명단에서 고른 인력 id. 확신이 없으면 null — 화면이 사람에게 고르게 한다. */
  workerId: string | null;
  /** 원문에 나온 이름 표기. workerId가 null일 때 화면이 보여준다. */
  workerLabel: string;
  dates: DateSpec[];
  /** 시간대가 없으면 종일 불가 */
  startTime?: string;
  endTime?: string;
  polarity?: TimePolarity;
  /**
   * 짧은 사유(개인사정·병원·교육 등). 상세 병력은 넣지 않게 프롬프트가 지시하고, 긴 사유는 검증이 버린다.
   * 저장되는 값은 이것이 아니라 검토 화면의 사유 칸이다(`withReviewedReason`) — 사람이 보고 고치거나 지운 값만 남는다.
   */
  reason?: string;
  /** 이 항목의 근거가 된 원문 문장 — 사람이 검증하는 유일한 수단이다. */
  sourceText: string;
}

export interface ParseResult {
  entries: ParsedEntry[];
}

/** 검토 화면이 다루는 한 행 — 표현을 실제 날짜로 편 뒤의 모양. */
export interface ResolvedEntry extends ParsedEntry {
  /** 그 달에서 실제로 해당하는 날짜들. 비어 있으면 화면이 "해석 실패"로 보여준다. */
  resolvedDates: string[];
  /** 이 항목이 만들 근무 불가 블록. 사람이 확인하고 저장한다. */
  blocks: UnavailableBlock[];
}

// ── 모델 출력 스키마 (Gemini responseJsonSchema) ─────────────────────────────
// additionalProperties:false + required로 출력 모양을 좁힌다. 지켜졌다고 믿지 않고 아래 검증이 다시 본다.

const DATE_SPEC_SCHEMA = {
  type: "object",
  properties: {
    kind: { type: "string", enum: ["day", "dayRange", "everyWeekday", "nthWeekday"] },
    day: { type: "integer", minimum: 1, maximum: 31 },
    fromDay: { type: "integer", minimum: 1, maximum: 31 },
    toDay: { type: "integer", minimum: 1, maximum: 31 },
    weekday: { type: "integer", minimum: 0, maximum: 6 },
    nth: { type: "integer", minimum: -1, maximum: 5 },
  },
  required: ["kind"],
  additionalProperties: false,
};

const PARSE_TOOL_NAME = "record_unavailability";

/**
 * 모델 출력 계약. `input_schema`만 Gemini `responseJsonSchema`로 보낸다
 * (`server/routes/ai/parse-availability.ts` → `server/ai/geminiClient.ts`). name·description은 보내지 않는다.
 */
export const PARSE_TOOL_SCHEMA = {
  name: PARSE_TOOL_NAME,
  description:
    "문자·카톡으로 받은 지원인력의 근무 불가 사정을 구조화한다. " +
    "날짜는 계산하지 말고 원문의 표현을 그대로 kind로 옮긴다. " +
    "이름이 후보 명단의 누구인지 확신할 수 없으면 workerId를 null로 둔다.",
  input_schema: {
    // `as const`는 도구 호출 SDK 시절의 타입 맞춤이다 — REST 요청은 JSON 그대로라 동작과 무관하다.
    type: "object" as const,
    properties: {
      entries: {
        type: "array",
        items: {
          type: "object",
          properties: {
            workerId: { type: ["string", "null"] },
            workerLabel: { type: "string" },
            dates: { type: "array", items: DATE_SPEC_SCHEMA },
            startTime: { type: "string" },
            endTime: { type: "string" },
            polarity: { type: "string", enum: ["unavailable", "availableOnly"] },
            reason: { type: "string" },
            sourceText: { type: "string" },
          },
          required: ["workerId", "workerLabel", "dates", "sourceText"],
          additionalProperties: false,
        },
      },
    },
    required: ["entries"],
    additionalProperties: false,
  },
};

// ── 검증 ────────────────────────────────────────────────────────────────────
// 응답 스키마를 걸어도 다시 본다. 스키마는 모양을 보장하지만 **의미**는 보장하지 않는다
// (없는 인력 id, 시작>종료, 명단에 없는 이름 등).

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 모델이 준 사유 — 짧은 라벨일 때만 받는다. 비었거나 길면 `{}`(사유 없음). */
function shortReason(reason: unknown): { reason?: string } {
  if (typeof reason !== "string") return {};
  const trimmed = reason.trim();
  return trimmed !== "" && trimmed.length <= MAX_PARSED_REASON_LENGTH ? { reason: trimmed } : {};
}

/**
 * 모델 출력을 검증한다. 못 믿을 항목은 **버리지 않고** 고쳐서 남긴다 —
 * workerId가 명단에 없으면 null로 낮춰 사람이 고르게 한다. 조용히 버리면
 * 사용자는 자기가 붙여넣은 문장이 왜 사라졌는지 알 수 없다.
 */
export function validateParseResult(value: unknown, knownWorkerIds: Set<string>): ParseResult {
  if (!isPlainObject(value) || !Array.isArray(value.entries)) {
    throw new Error("ai-parse-invalid-output");
  }
  const entries = value.entries.slice(0, MAX_PARSED_ENTRIES).flatMap((raw): ParsedEntry[] => {
    if (!isPlainObject(raw)) return [];
    const { workerId, workerLabel, dates, startTime, endTime, polarity, reason, sourceText } = raw;

    if (typeof workerLabel !== "string" || typeof sourceText !== "string") return [];
    if (!Array.isArray(dates)) return [];
    const validDates = dates.filter(isValidDateSpec);
    if (validDates.length === 0) return [];

    // 명단에 없는 id는 **거부가 아니라 강등**이다. 사람이 고르면 된다.
    const resolvedWorkerId = typeof workerId === "string" && knownWorkerIds.has(workerId)
      ? workerId
      : null;

    const hasTime = typeof startTime === "string" && typeof endTime === "string";
    if (hasTime && (!isValidTimeString(startTime) || !isValidTimeString(endTime)
      || toMinutes(startTime) >= toMinutes(endTime))) {
      // 시간이 이상하면 시간만 버리고 종일 불가로 낮춘다 — 날짜는 살린다.
      return [{ workerId: resolvedWorkerId, workerLabel, dates: validDates, sourceText, ...shortReason(reason) }];
    }

    return [{
      workerId: resolvedWorkerId,
      workerLabel,
      dates: validDates,
      sourceText,
      ...(hasTime && { startTime, endTime }),
      ...(hasTime && { polarity: polarity === "availableOnly" ? "availableOnly" : "unavailable" as TimePolarity }),
      ...shortReason(reason),
    }];
  });

  return { entries };
}

/**
 * "오후만 가능"을 근무 불가 블록으로 뒤집는다.
 * [s,e)만 가능 → [00:00,s)와 [e,24:00)가 불가. 빈 구간은 만들지 않는다.
 */
function invertToUnavailable(date: string, startTime: string, endTime: string): UnavailableBlock[] {
  const blocks: UnavailableBlock[] = [];
  if (toMinutes(startTime) > 0) blocks.push({ date, startTime: "00:00", endTime: startTime });
  if (toMinutes(endTime) < MINUTES_PER_DAY) blocks.push({ date, startTime: endTime, endTime: "24:00" });
  return blocks;
}

/** 항목 하나를 그 달의 실제 근무 불가 블록으로 편다. */
export function resolveEntry(entry: ParsedEntry, year: number, month: number): ResolvedEntry {
  const resolvedDates = resolveDateSpecs(entry.dates, year, month);
  const blocks = resolvedDates.flatMap((date): UnavailableBlock[] => {
    if (entry.startTime === undefined || entry.endTime === undefined) {
      return [{ date, ...(entry.reason && { reason: entry.reason }) }]; // 종일 불가
    }
    const raw = entry.polarity === "availableOnly"
      ? invertToUnavailable(date, entry.startTime, entry.endTime)
      : [{ date, startTime: entry.startTime, endTime: entry.endTime }];
    return raw.map((block) => ({ ...block, ...(entry.reason && { reason: entry.reason }) }));
  });

  return { ...entry, resolvedDates, blocks: blocks.slice(0, MAX_UNAVAILABLE_BLOCKS_PER_MONTH) };
}

export function resolveEntries(entries: ParsedEntry[], year: number, month: number): ResolvedEntry[] {
  return entries.map((entry) => resolveEntry(entry, year, month));
}

/**
 * 검토 화면의 사유 칸 값으로 블록의 사유를 바꾼다 — 저장되는 사유는 사람이 본 그 칸뿐이다(B5-010).
 * 빈 칸이면 사유 없이 저장한다. 날짜·시간은 그대로 둔다.
 */
export function withReviewedReason(blocks: UnavailableBlock[], reason: string): UnavailableBlock[] {
  const trimmed = reason.trim();
  return blocks.map((block) => ({
    date: block.date,
    ...(block.startTime !== undefined && { startTime: block.startTime, endTime: block.endTime }),
    ...(trimmed !== "" && { reason: trimmed }),
  }));
}
