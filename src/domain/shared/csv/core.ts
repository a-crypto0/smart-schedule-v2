// src/domain/shared/csv/core.ts
// CSV 공통 처리 — RFC 4180 파싱, 헤더 이름→열 매핑, 오류 리포트.
// 파서별 규칙(계정·대상자·패턴·근무·주거코치)은 각 파일에 있다.

export interface ParseError {
  lineNumber: number;
  content: string;
  errors: string[];
}

/**
 * 헤더 이름 → 열 위치 매핑 (열 순서 무관)
 * 엑셀에서 열 순서를 바꾸거나 열을 추가해도 이름이 맞으면 읽는다.
 */
export function buildHeaderIndex(
  header: string[],
  required: string[],
): { index: Map<string, number>; missing: string[] } {
  const index = new Map<string, number>();
  header.forEach((h, i) => {
    const key = h.trim();
    if (key && !index.has(key)) index.set(key, i);
  });
  const missing = required.filter((h) => !index.has(h));
  return { index, missing };
}

/**
 * CSV 한 칸을 쓴다 — 구분자·따옴표·줄바꿈이 들어 있을 때만 감싸고 `"`를 이스케이프한다.
 * 급여·자부담 명세서가 같은 함수를 각자 들고 있었다(둘은 문자까지 동일했다).
 * 판정 문자에 `\r`를 넣은 것은 CR만 든 값이 감싸이지 않은 채 나가면 일부 리더가
 * 행이 끝난 것으로 읽기 때문이다(scheduleExport가 이미 그렇게 하고 있었다).
 */
export function csvCell(value: string | number): string {
  const text = String(value);
  if (!/[",\n\r]/.test(text)) return text;
  return `"${text.replace(/"/g, '""')}"`;
}

/** CSV 한 줄 — 각 칸을 csvCell로 쓰고 쉼표로 잇는다. */
export function csvRow(cells: Array<string | number>): string {
  return cells.map(csvCell).join(",");
}

/**
 * 검증 오류 전체를 CSV 리포트로 생성 (다운로드용)
 * 화면에는 일부만 보여도 전체 목록은 파일로 확인할 수 있게 한다.
 */
export function generateParseErrorReport(errors: ParseError[]): string {
  const bom = "﻿";
  const quote = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const rows = errors.map((e) =>
    [String(e.lineNumber), quote(e.content), quote(e.errors.join(" / "))].join(","),
  );
  return bom + ["줄번호,내용,오류", ...rows].join("\n");
}

/**
 * CSV 문자열을 파싱 (RFC 4180 준수)
 * - 큰따옴표로 감싼 필드 지원: 필드 안의 쉼표, 줄바꿈, 이스케이프된 따옴표("")를 보존
 * - 따옴표 없는 필드는 앞뒤 공백 제거
 * - CRLF / LF 모두 처리, BOM 제거, 완전히 빈 행 제외
 */
export function parseCSV(csvText: string): string[][] {
  // UTF-8 BOM 제거
  const text = csvText.startsWith("\uFEFF") ? csvText.slice(1) : csvText;

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let fieldWasQuoted = false;

  const pushField = () => {
    // 따옴표로 감싼 필드는 내용 그대로, 그 외에는 앞뒤 공백 제거
    row.push(fieldWasQuoted ? field : field.trim());
    field = "";
    fieldWasQuoted = false;
  };
  const pushRow = () => {
    pushField();
    rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'; // 이스케이프된 따옴표
          i++;
        } else {
          inQuotes = false; // 따옴표 닫기
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      fieldWasQuoted = true;
    } else if (ch === ",") {
      pushField();
    } else if (ch === "\r") {
      // CRLF의 CR은 무시 (다음 LF에서 행 종료)
    } else if (ch === "\n") {
      pushRow();
    } else {
      field += ch;
    }
  }

  // 마지막 필드/행 처리 (파일 끝에 줄바꿈이 없을 때)
  if (field.length > 0 || row.length > 0 || fieldWasQuoted) {
    pushRow();
  }

  // 모든 셀이 빈 문자열인 행 제거
  return rows.filter((r) => r.some((cell) => cell.length > 0));
}
