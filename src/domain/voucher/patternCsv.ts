// src/domain/voucher/patternCsv.ts
// 반복 패턴 CSV — 대상자·서비스·요일·시간·인력 + 공휴일(패턴 창의 세 선택지)·익일종료.
// 공휴일·익일종료·메모는 선택 열이다(비우면 요일대로·아니오). 옛 템플릿의 `공휴일제외`(예/아니오)·`야간근무`도 받는다.
import type { Client, Worker } from "@/types";
import {
  buildNameMatcher, homonymError, normalizeCsvTime, parseCSV, resolveHeaderIndexOrError, type ParseError,
} from "@/domain/shared/csv/core";
import { isServiceName } from "@/domain/service/serviceRegistry";
import { isConsistentTimeRange } from "@/domain/schedule/scheduleMutation";
import {
  PATTERN_HOLIDAY_POLICIES, PATTERN_HOLIDAY_POLICY_TABLE, type PatternHolidayPolicy,
} from "@/domain/voucher/patternHolidayPolicy";

const DAY_CHAR_MAP: Record<string, number> = {
  일: 0, 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6,
};

export interface ParsedPattern {
  lineNumber: number;
  clientName: string;
  dayOfWeek: number[];
  service: string;
  workerName: string;
  startTime: string;
  endTime: string;
  holidayPolicy: PatternHolidayPolicy;
  isOvernightEnd: boolean;
  note: string;
}

function parseDays(value: string): number[] | null {
  if (!value) return null;
  const days: number[] = [];
  for (const ch of value) {
    if (!(ch in DAY_CHAR_MAP)) return null;
    const n = DAY_CHAR_MAP[ch];
    if (!days.includes(n)) days.push(n);
  }
  return days.length > 0 ? days.sort() : null;
}

/** 예/아니오 칸 — 비우면 아니오. 그 밖의 값은 null. */
function parseYesNo(value: string): boolean | null {
  if (value === "예") return true;
  if (value === "아니오" || value === "") return false;
  return null;
}

/** `공휴일` 칸의 값 = 패턴 창 라벨(띄어쓰기 무시) → 정책. 비우면 요일대로. */
const HOLIDAY_POLICY_BY_LABEL = new Map<string, PatternHolidayPolicy>(
  PATTERN_HOLIDAY_POLICIES.map((policy) => [PATTERN_HOLIDAY_POLICY_TABLE[policy].label.replace(/\s+/g, ""), policy]),
);
const HOLIDAY_LABELS_TEXT = PATTERN_HOLIDAY_POLICIES.map((policy) => `'${PATTERN_HOLIDAY_POLICY_TABLE[policy].label}'`).join("·");

/** `공휴일` 칸이 있으면 그 값, 없거나 비었으면 옛 `공휴일제외`(예 = 공휴일 제외). */
function parseHolidayPolicy(policyText: string, oldSkipText: string): { policy: PatternHolidayPolicy } | { error: string } {
  if (policyText) {
    const policy = HOLIDAY_POLICY_BY_LABEL.get(policyText.replace(/\s+/g, ""));
    return policy ? { policy } : { error: `공휴일은 ${HOLIDAY_LABELS_TEXT} 중 하나여야 합니다(비워두면 요일대로).` };
  }
  const skip = parseYesNo(oldSkipText);
  if (skip === null) return { error: "공휴일제외는 '예' 또는 '아니오'여야 합니다." };
  return { policy: skip ? "exclude" : "include" };
}

export function parsePatternsFromCSV(
  csvText: string,
  clients: Client[],
  workers: Worker[]
): { valid: ParsedPattern[]; errors: ParseError[] } {
  const lines = parseCSV(csvText);
  const valid: ParsedPattern[] = [];
  const errors: ParseError[] = [];

  // 열 순서 무관 — 필수 열 이름만 있으면 됨 (공휴일·익일종료·메모는 선택)
  const header = resolveHeaderIndexOrError(lines, ["대상자", "요일", "서비스", "지원인력", "시작", "종료"]);
  if (header.error) return { valid: [], errors: [header.error] };
  const { col } = header;

  // 저장 단계(PatternList)가 이름으로 id를 다시 찾으므로, 이름이 하나로 정해지는 행만 통과시킨다.
  // 동명이인을 통과시키면 첫 사람이 조용히 골라진다(A2-001).
  const matchClient = buildNameMatcher(clients);
  const matchWorker = buildNameMatcher(workers);

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const lineNumber = i + 1;

    const clientName = col(line, "대상자");
    if (!clientName) continue;

    const dayStr = col(line, "요일");
    const service = col(line, "서비스");
    const workerName = col(line, "지원인력");
    const startRaw = col(line, "시작");
    const endRaw = col(line, "종료");
    const holidayRaw = col(line, "공휴일");
    const oldSkipRaw = col(line, "공휴일제외");
    const overnightRaw = col(line, "익일종료") || col(line, "야간근무");
    const note = col(line, "메모");
    const lineErrors: string[] = [];

    const clientMatch = matchClient(clientName);
    if (clientMatch.kind === "missing") lineErrors.push(`대상자 '${clientName}'을(를) 찾을 수 없습니다.`);
    if (clientMatch.kind === "ambiguous") lineErrors.push(homonymError("대상자", clientName, clientMatch.count));
    const workerMatch = matchWorker(workerName);
    if (workerMatch.kind === "missing") lineErrors.push(`지원인력 '${workerName}'을(를) 찾을 수 없습니다.`);
    if (workerMatch.kind === "ambiguous") lineErrors.push(homonymError("지원인력", workerName, workerMatch.count));
    if (!isServiceName(service)) lineErrors.push(`서비스 '${service}'이(가) 올바르지 않습니다.`);

    const days = parseDays(dayStr);
    if (!days) lineErrors.push("요일은 한글 요일 문자 조합이어야 합니다. 예: 월화수목금");

    const startTime = normalizeCsvTime(startRaw);
    if (!startTime) lineErrors.push("시작 시간 형식이 올바르지 않습니다. 예: 09:00");
    const endTime = normalizeCsvTime(endRaw);
    if (!endTime) lineErrors.push("종료 시간 형식이 올바르지 않습니다. 예: 18:00");

    const holiday = parseHolidayPolicy(holidayRaw, oldSkipRaw);
    if ("error" in holiday) lineErrors.push(holiday.error);

    const isOvernightEnd = parseYesNo(overnightRaw);
    if (isOvernightEnd === null) lineErrors.push("익일종료는 '예' 또는 '아니오'(비워두면 아니오)여야 합니다.");

    // 서버(`/api/patterns`)와 같은 방향 검사 — 여기서 걸러야 미리보기에서 보이고 저장 단계에서 하나씩 실패하지 않는다.
    if (startTime && endTime && isOvernightEnd !== null && !isConsistentTimeRange(startTime, endTime, isOvernightEnd)) {
      lineErrors.push(isOvernightEnd
        ? "익일종료가 '예'이면 종료 시간이 시작 시간보다 일러야 합니다. 예: 22:00~07:00"
        : "종료 시간은 시작 시간보다 이후여야 합니다. 자정을 넘기면 익일종료를 '예'로 적어주세요.");
    }

    if (lineErrors.length > 0 || "error" in holiday) {
      errors.push({ lineNumber, content: line.join(","), errors: lineErrors });
    } else {
      valid.push({
        lineNumber,
        clientName,
        dayOfWeek: days!,
        service,
        workerName,
        startTime: startTime!,
        endTime: endTime!,
        holidayPolicy: holiday.policy,
        isOvernightEnd: isOvernightEnd!,
        note,
      });
    }
  }

  return { valid, errors };
}

export function generatePatternTemplate(): string {
  const bom = "﻿";
  return (
    bom +
    `대상자,요일,서비스,지원인력,시작,종료,공휴일,익일종료,메모
김영희,월화수목금,활동지원,박철수,09:00,12:00,공휴일 제외,아니오,오전 서비스
이철수,화목,방문요양,이영희,14:00,17:00,요일대로,아니오,
김영희,월화수목금토일,활동지원,박철수,22:00,07:00,공휴일만,예,공휴일 야간`
  );
}
