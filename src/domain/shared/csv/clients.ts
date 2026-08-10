// src/domain/shared/csv/clients.ts
// 대상자 CSV — 이름만 받는 최소 형식.
import { buildHeaderIndex, parseCSV, type ParseError } from "@/domain/shared/csv/core";

export interface ParsedClient {
  lineNumber: number;
  name: string;
}

/**
 * 대상자 CSV 파싱 및 검증
 */
export function parseClientsFromCSV(
  csvText: string,
  existingClientNames: string[]
): { valid: ParsedClient[]; errors: ParseError[] } {
  const lines = parseCSV(csvText);
  const valid: ParsedClient[] = [];
  const errors: ParseError[] = [];

  // 헤더 확인 — '이름' 열이 어느 위치에 있든 찾아서 사용
  if (lines.length === 0 || lines[0].length < 1) {
    return { valid: [], errors: [{ lineNumber: 1, content: "", errors: ["CSV 형식이 잘못되었습니다."] }] };
  }

  const { index: headerIndex, missing } = buildHeaderIndex(lines[0], ["이름"]);
  if (missing.length > 0) {
    return {
      valid: [],
      errors: [{
        lineNumber: 1,
        content: lines[0].join(","),
        errors: ["'이름' 열이 필요합니다. (열 순서는 상관없습니다)"],
      }],
    };
  }
  const nameCol = headerIndex.get("이름")!;

  // 데이터 행 처리
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const lineNumber = i + 1;

    const name = line[nameCol]?.trim() ?? "";
    if (!name) continue; // 빈 줄 무시

    const lineErrors: string[] = [];

    // 검증
    if (!name || name.length === 0) {
      lineErrors.push("이름은 필수입니다.");
    } else if (existingClientNames.includes(name)) {
      lineErrors.push("이미 존재하는 대상자입니다.");
    }

    if (lineErrors.length > 0) {
      errors.push({ lineNumber, content: line.join(","), errors: lineErrors });
    } else {
      valid.push({ lineNumber, name });
    }
  }

  return { valid, errors };
}

export function generateClientTemplate(): string {
  const bom = "\uFEFF"; // UTF-8 BOM
  return (
    bom +
    `이름
김영희
박철수
이준호
정미영
이순신`
  );
}
