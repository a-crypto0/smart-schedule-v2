// src/domain/shared/csv/schedules.ts
// 단발 근무 일괄 등록 CSV. 엑셀 관용 표기(2026.7.3, 9:00)를 정규화해 받는다.
import { SERVICES } from "@/constants";
import type { Client, Worker } from "@/types";
import { buildHeaderIndex, buildNameMatcher, homonymError, parseCSV, type ParseError } from "@/domain/shared/csv/core";

export interface ParsedScheduleRow {
  lineNumber: number;
  date: string; // YYYY-MM-DD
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

/** 엑셀 관용 날짜 표기(2026-7-3, 2026.07.03, 2026/7/3)를 YYYY-MM-DD로 정규화. 실제 달력 날짜가 아니면 null. */
function normalizeDateField(value: string): string | null {
  const m = value.trim().match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/);
  if (!m) return null;
  const [, y, mo, d] = m;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** 9:00 → 09:00 정규화. 형식이 아니면 null. */
function normalizeTimeField(value: string): string | null {
  const m = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, "0")}:${m[2]}`;
}

/**
 * 근무 CSV 파싱 및 검증 — 엑셀에서 만든 근무표를 그대로 일괄 등록하기 위한 파서.
 * 열 순서 무관, 야간근무·메모는 선택(빈 값 = 아니오/빈 메모).
 * 대상자·지원인력·서비스는 시스템에 등록된 이름과 일치해야 한다.
 * 같은 이름이 둘 이상이면(동명이인) 그 행은 오류다 — 마지막 사람으로 조용히 찍지 않는다(A2-001).
 */
export function parseSchedulesFromCSV(
  csvText: string,
  clients: Client[],
  workers: Worker[],
): { valid: ParsedScheduleRow[]; errors: ParseError[] } {
  const lines = parseCSV(csvText);
  const valid: ParsedScheduleRow[] = [];
  const errors: ParseError[] = [];

  if (lines.length === 0) {
    return { valid: [], errors: [{ lineNumber: 1, content: "", errors: ["CSV 형식이 잘못되었습니다."] }] };
  }

  const requiredHeaders = ["날짜", "대상자", "서비스", "지원인력", "시작", "종료"];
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

  const matchClient = buildNameMatcher(clients);
  const matchWorker = buildNameMatcher(workers);
  const serviceSet = new Set<string>(SERVICES);

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const lineNumber = i + 1;

    const dateRaw = col(line, "날짜");
    const clientName = col(line, "대상자");
    if (!dateRaw && !clientName) continue; // 빈 줄 무시

    const service = col(line, "서비스");
    const workerName = col(line, "지원인력");
    const startRaw = col(line, "시작");
    const endRaw = col(line, "종료");
    const overnightRaw = col(line, "야간근무");
    const note = col(line, "메모");
    const lineErrors: string[] = [];

    const date = normalizeDateField(dateRaw);
    if (!date) lineErrors.push("날짜 형식이 올바르지 않습니다. 예: 2026-07-06");

    const clientMatch = matchClient(clientName);
    const client = clientMatch.kind === "found" ? clientMatch.item : undefined;
    if (clientMatch.kind === "missing") lineErrors.push(`대상자 '${clientName}'을(를) 찾을 수 없습니다.`);
    if (clientMatch.kind === "ambiguous") lineErrors.push(homonymError("대상자", clientName, clientMatch.count));
    const workerMatch = matchWorker(workerName);
    const worker = workerMatch.kind === "found" ? workerMatch.item : undefined;
    if (workerMatch.kind === "missing") lineErrors.push(`지원인력 '${workerName}'을(를) 찾을 수 없습니다.`);
    if (workerMatch.kind === "ambiguous") lineErrors.push(homonymError("지원인력", workerName, workerMatch.count));
    if (!serviceSet.has(service)) lineErrors.push(`서비스 '${service}'이(가) 올바르지 않습니다.`);

    const startTime = normalizeTimeField(startRaw);
    if (!startTime) lineErrors.push("시작 시간 형식이 올바르지 않습니다. 예: 09:00");
    const endTime = normalizeTimeField(endRaw);
    if (!endTime) lineErrors.push("종료 시간 형식이 올바르지 않습니다. 예: 18:00");

    let isOvernightEnd = false;
    if (overnightRaw === "예") isOvernightEnd = true;
    else if (overnightRaw !== "" && overnightRaw !== "아니오") {
      lineErrors.push("야간근무는 '예' 또는 '아니오'(비워두면 아니오)여야 합니다.");
    }

    if (startTime && endTime && !isOvernightEnd && startTime >= endTime) {
      lineErrors.push("종료 시간은 시작 시간보다 이후여야 합니다. 자정을 넘기면 야간근무를 '예'로 적어주세요.");
    }

    if (lineErrors.length > 0) {
      errors.push({ lineNumber, content: line.join(","), errors: lineErrors });
    } else {
      valid.push({
        lineNumber,
        date: date!,
        clientId: client!.id,
        clientName: client!.name,
        service,
        workerId: worker!.id,
        workerName: worker!.name,
        startTime: startTime!,
        endTime: endTime!,
        isOvernightEnd,
        note,
      });
    }
  }

  return { valid, errors };
}

export function generateScheduleTemplate(): string {
  const bom = "﻿";
  return (
    bom +
    `날짜,대상자,서비스,지원인력,시작,종료,야간근무,메모
2026-07-06,김영희,활동지원,박철수,09:00,12:00,아니오,
2026-07-07,이철수,방문요양,이영희,14:00,17:00,,오후 방문`
  );
}
