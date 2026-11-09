// src/domain/shared/csv/patterns.ts
// 반복 패턴 CSV — 대상자·서비스·요일·시간·인력.
import { SERVICES } from "@/constants";
import type { Client, Worker } from "@/types";
import { buildHeaderIndex, buildNameMatcher, homonymError, parseCSV, type ParseError } from "@/domain/shared/csv/core";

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
  skipHolidays: boolean;
  isOvernightEnd: boolean;
  note: string;
}

function parseTimeField(value: string): boolean {
  return /^\d{2}:\d{2}$/.test(value);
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

function parseBool(value: string): boolean | null {
  if (value === "예") return true;
  if (value === "아니오") return false;
  return null;
}

export function parsePatternsFromCSV(
  csvText: string,
  clients: Client[],
  workers: Worker[]
): { valid: ParsedPattern[]; errors: ParseError[] } {
  const lines = parseCSV(csvText);
  const valid: ParsedPattern[] = [];
  const errors: ParseError[] = [];

  if (lines.length === 0) {
    return { valid: [], errors: [{ lineNumber: 1, content: "", errors: ["CSV 형식이 잘못되었습니다."] }] };
  }

  // 열 순서 무관 — 필수 열 이름만 있으면 됨 (메모는 선택)
  const requiredHeaders = ["대상자", "요일", "서비스", "지원인력", "시작", "종료", "공휴일제외", "야간근무"];
  const { index: headerIndex, missing } = buildHeaderIndex(lines[0], requiredHeaders);
  if (missing.length > 0) {
    return {
      valid: [],
      errors: [{
        lineNumber: 1,
        content: lines[0].join(","),
        errors: [`필수 열이 없습니다: ${missing.join(", ")} (열 순서는 상관없습니다)`],
      }],
    };
  }
  const col = (line: string[], name: string) => {
    const idx = headerIndex.get(name);
    return idx === undefined ? "" : line[idx]?.trim() ?? "";
  };

  // 저장 단계(PatternList)가 이름으로 id를 다시 찾으므로, 이름이 하나로 정해지는 행만 통과시킨다.
  // 동명이인을 통과시키면 첫 사람이 조용히 골라진다(A2-001).
  const matchClient = buildNameMatcher(clients);
  const matchWorker = buildNameMatcher(workers);
  const serviceSet = new Set<string>(SERVICES);

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const lineNumber = i + 1;

    const clientName = col(line, "대상자");
    if (!clientName) continue;

    const dayStr = col(line, "요일");
    const service = col(line, "서비스");
    const workerName = col(line, "지원인력");
    const startTime = col(line, "시작");
    const endTime = col(line, "종료");
    const skipHolidaysStr = col(line, "공휴일제외");
    const isOvernightStr = col(line, "야간근무");
    const note = col(line, "메모");
    const lineErrors: string[] = [];

    const clientMatch = matchClient(clientName);
    if (clientMatch.kind === "missing") lineErrors.push(`대상자 '${clientName}'을(를) 찾을 수 없습니다.`);
    if (clientMatch.kind === "ambiguous") lineErrors.push(homonymError("대상자", clientName, clientMatch.count));
    const workerMatch = matchWorker(workerName);
    if (workerMatch.kind === "missing") lineErrors.push(`지원인력 '${workerName}'을(를) 찾을 수 없습니다.`);
    if (workerMatch.kind === "ambiguous") lineErrors.push(homonymError("지원인력", workerName, workerMatch.count));
    if (!serviceSet.has(service)) lineErrors.push(`서비스 '${service}'이(가) 올바르지 않습니다.`);

    const days = parseDays(dayStr);
    if (!days) lineErrors.push("요일은 한글 요일 문자 조합이어야 합니다. 예: 월화수목금");

    if (!parseTimeField(startTime)) lineErrors.push("시작 시간 형식이 올바르지 않습니다. 예: 09:00");
    if (!parseTimeField(endTime)) lineErrors.push("종료 시간 형식이 올바르지 않습니다. 예: 18:00");

    const skipHolidays = parseBool(skipHolidaysStr);
    if (skipHolidays === null) lineErrors.push("공휴일제외는 '예' 또는 '아니오'여야 합니다.");

    const isOvernightEnd = parseBool(isOvernightStr);
    if (isOvernightEnd === null) lineErrors.push("야간근무는 '예' 또는 '아니오'여야 합니다.");

    if (lineErrors.length > 0) {
      errors.push({ lineNumber, content: line.join(","), errors: lineErrors });
    } else {
      valid.push({
        lineNumber,
        clientName,
        dayOfWeek: days!,
        service,
        workerName,
        startTime,
        endTime,
        skipHolidays: skipHolidays!,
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
    `대상자,요일,서비스,지원인력,시작,종료,공휴일제외,야간근무,메모
김영희,월화수목금,활동지원,박철수,09:00,12:00,아니오,아니오,오전 서비스
이철수,화목,방문요양,이영희,14:00,17:00,예,아니오,`
  );
}
