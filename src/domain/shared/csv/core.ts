// src/domain/shared/csv/core.ts
// CSV 공통 처리 — RFC 4180 파싱, 헤더 이름→열 매핑, 오류 리포트.
// 파서별 규칙(계정·대상자·패턴·근무·주거코치)은 각 파일에 있다.

export interface ParseError {
  lineNumber: number;
  content: string;
  errors: string[];
}

/** 열 이름 비교 키 — 띄어쓰기를 무시한다(`익일 종료` = `익일종료`). */
function headerKey(name: string): string {
  return name.replace(/\s+/g, "");
}

/**
 * 헤더 이름 → 열 위치 매핑 (열 순서 무관, 띄어쓰기 무시)
 * 엑셀에서 열 순서를 바꾸거나 열을 추가해도 이름이 맞으면 읽는다.
 */
export function buildHeaderIndex(
  header: string[],
  required: string[],
): { index: Map<string, number>; missing: string[] } {
  const index = new Map<string, number>();
  header.forEach((h, i) => {
    const key = headerKey(h);
    if (key && !index.has(key)) index.set(key, i);
  });
  const missing = required.filter((h) => !index.has(headerKey(h)));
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
      const idx = index.get(headerKey(name));
      return idx === undefined ? "" : line[idx]?.trim() ?? "";
    },
  };
}

/**
 * CSV 시각 칸 → `HH:MM`. 형식이 아니거나 0~23시·0~59분 밖이면 null.
 * 엑셀은 `09:00`을 시각으로 바꿔 `9:00`으로 저장하고, 셀 서식에 따라 `9:00:00`·`오전 9:00`·`9:00 AM`이나
 * 숫자 `900`으로도 남긴다 — 사람이 바로잡을 수 없는 변형이라 모두 받는다(패턴·근무 CSV).
 * 초는 `00`만 받는다. 오전·오후(AM·PM)가 붙으면 1~12시(오전 12시 = 0시, 오후 12시 = 12시, `오전 0:30`도 0시)다.
 */
export function normalizeCsvTime(value: string): string | null {
  const text = value.trim().replace(/\s+/g, " ");
  const meridiem = text.match(/^(오전|오후|AM|PM)\s?(.+)$/i) ?? text.match(/^(.+?)\s?(오전|오후|AM|PM)$/i);
  const [clock, half] = meridiem
    ? /^(오전|오후|AM|PM)$/i.test(meridiem[1]) ? [meridiem[2], meridiem[1]] : [meridiem[1], meridiem[2]]
    : [text, null];
  const m = clock.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/) ?? clock.match(/^(\d{1,2})(\d{2})$/);
  if (!m || (m[3] !== undefined && m[3] !== "00")) return null;
  let hour = Number(m[1]);
  const minute = Number(m[2]);
  if (minute > 59) return null;
  if (half) {
    if (hour > 12) return null;
    const pm = /^(오후|PM)$/i.test(half);
    hour = pm ? (hour === 12 ? 12 : hour + 12) : hour === 12 ? 0 : hour;
  }
  if (hour > 23) return null;
  return `${String(hour).padStart(2, "0")}:${m[2]}`;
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
 * 엑셀이 수식으로 읽는 첫 글자 — `= + - @`, 탭·CR, 그리고 한글 입력기에서 나오는 전각 `＝ ＋ － ＠`.
 * 앞에 `'`가 0개 이상 붙어 있어도 같은 식으로 본다(붙일 때와 뗄 때 같은 식을 쓴다).
 */
const CSV_FORMULA_LEAD = /^'*[=+\-@\t\r\uFF1D\uFF0B\uFF0D\uFF20]/;

/**
 * 엑셀이 수식으로 읽는 첫 글자 앞에 `'`를 붙인다(B5-008).
 * 이름·메모 같은 글자 칸이 `=HYPERLINK(…)`로 시작하면 엑셀에서 열 때 수식이 된다 — 가입 이름·근무 메모가 그대로
 * 급여·근무 CSV에 실린다. `'`는 엑셀이 "글자로 읽으라"는 표시로 쓰는 글자다.
 * 이미 앞에 `'`가 있고 그 뒤에 수식 글자가 오는 값(`'=x`)도 하나 더 붙인다 — 읽을 때 `'` 하나만 떼므로(`parseCSV`)
 * 내보낸 값이 그대로 돌아온다.
 * 숫자(number)는 이 함수를 거치지 않는다(`csvCell`) — 음수 금액 `-1`은 숫자 칸 그대로다. 글자 "-1"은 글자라 `'-1`이 된다
 * (숫자는 숫자로 넘긴다).
 */
export function csvSafeText(text: string): string {
  return CSV_FORMULA_LEAD.test(text) ? `'${text}` : text;
}

/** `csvSafeText`가 붙인 `'` 하나를 뗀다 — 우리가 내보낸 CSV(근무표·주거코치 템플릿의 이름·메모)를 다시 받을 때. */
function stripCsvSafePrefix(text: string): string {
  return text.startsWith("'") && CSV_FORMULA_LEAD.test(text.slice(1)) ? text.slice(1) : text;
}

/**
 * CSV 한 칸을 쓴다 — 글자는 수식 첫 글자를 무해화하고(`csvSafeText`), 구분자·따옴표·줄바꿈이 들어 있을 때만
 * 감싸고 `"`를 이스케이프한다. 숫자는 무해화하지 않는다(음수도 숫자 칸으로 남는다).
 * 판정 문자에 `\r`를 넣은 것은 CR만 든 값이 감싸이지 않은 채 나가면 일부 리더가
 * 행이 끝난 것으로 읽기 때문이다.
 */
export function csvCell(value: string | number): string {
  const text = typeof value === "number" ? String(value) : csvSafeText(value);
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
 * 내용 칸은 사용자가 올린 줄이라 다른 CSV와 같은 `csvCell`로 쓴다(수식 무해화, B5-008).
 * 비밀번호처럼 남기면 안 되는 칸은 파서가 `content`를 만들 때 가린다(계정 CSV, B5-019).
 */
export function generateParseErrorReport(errors: ParseError[]): string {
  const bom = "\uFEFF";
  const rows = errors.map((e) => csvRow([e.lineNumber, e.content, e.errors.join(" / ")]));
  return bom + ["줄번호,내용,오류", ...rows].join("\n");
}

/**
 * CSV 문자열을 파싱 (RFC 4180 준수)
 * - 큰따옴표로 감싼 필드 지원: 필드 안의 쉼표, 줄바꿈, 이스케이프된 따옴표("")를 보존
 * - 따옴표 없는 필드는 앞뒤 공백 제거
 * - CRLF / LF 모두 처리, BOM 제거, 완전히 빈 행 제외
 * - 수식 글자 앞의 `'` 하나는 뗀다(`csvSafeText`의 반대 — 내보낸 이름·메모가 그대로 돌아온다).
 *   계정 CSV는 `keepFormulaGuard`로 끈다 — 우리가 내보내는 형식이 아니고, 비밀번호는 적은 글자 그대로여야 한다.
 */
export function parseCSV(csvText: string, options: { keepFormulaGuard?: boolean } = {}): string[][] {
  const unguard = options.keepFormulaGuard ? (value: string) => value : stripCsvSafePrefix;
  // UTF-8 BOM 제거
  const text = csvText.startsWith("\uFEFF") ? csvText.slice(1) : csvText;

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let fieldWasQuoted = false;

  const pushField = () => {
    // 따옴표로 감싼 필드는 내용 그대로, 그 외에는 앞뒤 공백 제거.
    // 내보낼 때 수식 글자 앞에 붙인 `'`(csvSafeText)는 떼어 원래 값으로 받는다.
    row.push(unguard(fieldWasQuoted ? field : field.trim()));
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

  return rows.filter((r) => r.some((cell) => cell.length > 0));
}
