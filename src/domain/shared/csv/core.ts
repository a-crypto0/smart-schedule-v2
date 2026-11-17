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

/** 열 이름 → 그 칸의 값(앞뒤 공백 제거). 머리줄에 없는 열(선택 열)은 빈 문자열이다. */
type ColumnReader = (line: string[], name: string) => string;

/**
 * 열 이름으로 읽는 CSV의 머리줄 확인 — 빈 파일·필수 열 누락이면 그 오류 한 줄을, 아니면 열 읽기 함수를 준다.
 * 계정·패턴·근무 파서가 같은 오류 블록과 안내 문구("열 순서는 상관없습니다")를 복사해 두던 것(B2-011).
 * 대상자 CSV는 '이름' 한 열만 보며 안내 문구가 달라 따로 둔다.
 */
export function resolveHeaderIndexOrError(
  lines: string[][],
  required: string[],
): { col: ColumnReader; error?: undefined } | { col?: undefined; error: ParseError } {
  if (lines.length === 0) {
    return { error: { lineNumber: 1, content: "", errors: ["CSV 형식이 잘못되었습니다."] } };
  }
  const { index, missing } = buildHeaderIndex(lines[0], required);
  if (missing.length > 0) {
    return {
      error: {
        lineNumber: 1,
        content: lines[0].join(","),
        errors: [`필수 열이 없습니다: ${missing.join(", ")} (열 순서는 상관없습니다)`],
      },
    };
  }
  return {
    col: (line, name) => {
      const idx = index.get(name);
      return idx === undefined ? "" : line[idx]?.trim() ?? "";
    },
  };
}

/** 이름으로 찾은 결과 — 없음·하나·여럿(동명이인)을 구분한다. */
type NameMatch<T> =
  | { kind: "found"; item: T }
  | { kind: "missing" }
  | { kind: "ambiguous"; count: number };

/**
 * 이름 → 항목 찾기. **동명이인을 조용히 찍지 않는다**(A2-001).
 * 예전에는 `new Map(items.map((x) => [x.name, x]))`로 찾아 같은 이름이면 뒤 항목이 앞 항목을
 * 덮었다 — 다른 사람의 근무가 오류 없이 만들어지고, 그 사람 기준으로 겹침이 없으면 서버도 통과시킨다.
 * CSV에는 id 열이 없어 이름만으로는 고를 수 없으므로, 후보가 둘 이상이면 그 행을 오류로 낸다.
 */
export function buildNameMatcher<T extends { name: string }>(items: T[]): (name: string) => NameMatch<T> {
  const byName = new Map<string, T[]>();
  for (const item of items) {
    const list = byName.get(item.name);
    if (list) list.push(item);
    else byName.set(item.name, [item]);
  }
  return (name) => {
    const list = byName.get(name);
    if (!list) return { kind: "missing" };
    if (list.length > 1) return { kind: "ambiguous", count: list.length };
    return { kind: "found", item: list[0] };
  };
}

/**
 * 동명이인 행의 오류 문구. CSV 형식에 id 열이 없으므로 고치는 방법은 등록된 이름을 서로 다르게
 * 만드는 것(이름 뒤 구분자)이다 — 가져오기 화면의 안내 문구(`CSV_HOMONYM_HELP`)와 같은 규칙이다.
 */
export function homonymError(label: string, name: string, count: number): string {
  return `동명이인 — ${label} '${name}'이(가) ${count}명이라 누구인지 정할 수 없습니다. ` +
    `이름 뒤에 구분자를 붙여(예: ${name}A) 서로 다르게 등록한 뒤 그 이름으로 적어 주세요.`;
}

/** 가져오기 화면 안내 — 동명이인 규칙(위 `homonymError`와 같은 해결 방법). */
export const CSV_HOMONYM_HELP =
  "같은 이름이 둘 이상 등록돼 있으면 그 줄은 오류가 됩니다(동명이인). 이름 뒤에 구분자를 붙여(예: 김영희A) 서로 다르게 등록한 뒤 그 이름으로 적어 주세요.";

/**
 * CSV 한 칸을 쓴다 — 구분자·따옴표·줄바꿈이 들어 있을 때만 감싸고 `"`를 이스케이프한다.
 * 급여·자부담 명세서가 같은 함수를 각자 들고 있었다(둘은 문자까지 동일했다).
 * 판정 문자에 `\r`를 넣은 것은 CR만 든 값이 감싸이지 않은 채 나가면 일부 리더가
 * 행이 끝난 것으로 읽기 때문이다(scheduleExport가 이미 그렇게 하고 있었다).
 */
function csvCell(value: string | number): string {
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
