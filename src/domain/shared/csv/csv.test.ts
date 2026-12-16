// src/domain/shared/csv/csv.test.ts
import { describe, expect, it } from "vitest";
import { csvCell, csvRow, csvSafeText, normalizeCsvTime, parseCSV, generateParseErrorReport } from "@/domain/shared/csv/core";
import { parseClientsFromCSV } from "@/domain/shared/csv/clients";
import { parsePatternsFromCSV } from "@/domain/voucher/patternCsv";
import { generateScheduleTemplate, parseSchedulesFromCSV } from "@/domain/schedule/scheduleCsv";
import type { Client, Worker } from "@/types";

describe("parseCSV", () => {
  it("parses a simple comma-separated grid", () => {
    expect(parseCSV("a,b,c\n1,2,3")).toEqual([
      ["a", "b", "c"],
      ["1", "2", "3"],
    ]);
  });

  it("trims whitespace around unquoted fields", () => {
    expect(parseCSV(" a , b ,c")).toEqual([["a", "b", "c"]]);
  });

  it("preserves commas inside quoted fields", () => {
    expect(parseCSV('name,note\n"Kim, J",hello')).toEqual([
      ["name", "note"],
      ["Kim, J", "hello"],
    ]);
  });

  it("preserves escaped double quotes inside quoted fields", () => {
    expect(parseCSV('a,"He said ""hi"""')).toEqual([["a", 'He said "hi"']]);
  });

  it("keeps whitespace inside quoted fields", () => {
    expect(parseCSV('"  spaced  ",x')).toEqual([["  spaced  ", "x"]]);
  });

  it("handles newlines inside quoted fields", () => {
    expect(parseCSV('"line1\nline2",b')).toEqual([["line1\nline2", "b"]]);
  });

  it("handles CRLF line endings", () => {
    expect(parseCSV("a,b\r\nc,d\r\n")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("strips a UTF-8 BOM and drops fully empty rows", () => {
    expect(parseCSV("﻿a,b\n\n\nc,d\n")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("handles a file without a trailing newline", () => {
    expect(parseCSV("a,b")).toEqual([["a", "b"]]);
  });
});

describe("column-order-independent headers", () => {
  it("finds the 이름 column for clients regardless of position", () => {
    const csv = "번호,이름\n1,김영희\n2,박철수";
    const { valid, errors } = parseClientsFromCSV(csv, []);
    expect(errors).toEqual([]);
    expect(valid.map((v) => v.name)).toEqual(["김영희", "박철수"]);
  });

  it("parses patterns with reordered columns and optional 메모", () => {
    const clients = [{ id: "c1", name: "김영희" }] as Client[];
    const workers = [{ id: "w1", name: "박철수" }] as Worker[];
    const csv = "요일,대상자,지원인력,서비스,종료,시작,야간근무,공휴일제외\n월화,김영희,박철수,활동지원,12:00,09:00,아니오,아니오";
    const { valid, errors } = parsePatternsFromCSV(csv, clients, workers);
    expect(errors).toEqual([]);
    expect(valid).toHaveLength(1);
    expect(valid[0]).toMatchObject({
      clientName: "김영희",
      workerName: "박철수",
      startTime: "09:00",
      endTime: "12:00",
      note: "",
    });
  });
});

describe("normalizeCsvTime — 엑셀이 바꿔 저장한 시각", () => {
  it.each([
    ["09:00", "09:00"], ["9:00", "09:00"], ["0:00", "00:00"], ["0:05", "00:05"], ["23:59", "23:59"],
    ["9:00:00", "09:00"], ["900", "09:00"], ["0930", "09:30"], [" 9:30 ", "09:30"],
    ["오전 9:00", "09:00"], ["오후 9:00", "21:00"], ["오전 12:30", "00:30"], ["오후 12:00", "12:00"], ["오전 0:30", "00:30"],
    ["9:00 AM", "09:00"], ["9:00PM", "21:00"], ["12:00 am", "00:00"], ["오후 1:05:00", "13:05"],
  ])("%s → %s", (input, expected) => {
    expect(normalizeCsvTime(input)).toBe(expected);
  });

  it.each(["", "9", "18", "24:00", "9:60", "9:5", "9:00:30", "오후 13:00", "9시", "09-00", "12345", "0.375"])("'%s'는 시각이 아니다", (input) => {
    expect(normalizeCsvTime(input)).toBeNull();
  });
});

describe("generateParseErrorReport", () => {
  it("produces a BOM-prefixed CSV with one row per error", () => {
    const report = generateParseErrorReport([
      { lineNumber: 2, content: 'a,"b',
        errors: ["이름은 필수입니다.", "역할이 올바르지 않습니다."] },
    ]);
    expect(report.startsWith("﻿줄번호,내용,오류")).toBe(true);
    // 칸 쓰기는 다른 CSV와 같은 csvRow — 쉼표·따옴표가 든 칸만 감싼다
    expect(report).toContain('2,"a,""b",이름은 필수입니다. / 역할이 올바르지 않습니다.');
  });

  it("올린 줄이 수식 글자로 시작하면 리포트의 내용 칸에 '를 붙인다 (B5-008)", () => {
    const report = generateParseErrorReport([
      { lineNumber: 3, content: '=HYPERLINK("http://x.test","눌러")', errors: ["이름은 필수입니다."] },
    ]);
    expect(report.split("\n")[1]).toBe(`3,"'=HYPERLINK(""http://x.test"",""눌러"")",이름은 필수입니다.`);
  });
});

describe("CSV 수식 무해화 (B5-008)", () => {
  it("csvCell은 = + - @로 시작하는 글자 앞에 '를 붙인다", () => {
    expect(csvCell("=1+1")).toBe("'=1+1");
    expect(csvCell("+82-10-0000-0000")).toBe("'+82-10-0000-0000");
    expect(csvCell("-3시간 조정")).toBe("'-3시간 조정");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
  });

  it("탭·CR로 시작하는 글자와 전각 ＝ ＋ － ＠도 무해화한다", () => {
    expect(csvCell("\t=1+1")).toBe("'\t=1+1");
    // CR이 든 칸은 감싼다(행 끝으로 읽히지 않게)
    expect(csvCell("\r=1+1")).toBe(`"'\r=1+1"`);
    expect(csvCell("＝1+1")).toBe("'＝1+1");
    expect(csvCell("＋1")).toBe("'＋1");
    expect(csvCell("－1")).toBe("'－1");
    expect(csvCell("＠x")).toBe("'＠x");
  });

  it("숫자는 숫자 칸 그대로 — 음수 금액도 '를 붙이지 않는다", () => {
    expect(csvCell(-1)).toBe("-1");
    expect(csvCell(-12500.5)).toBe("-12500.5");
    expect(csvRow(["합계", -30000, 0])).toBe("합계,-30000,0");
  });

  it("글자로 넘긴 '-1'은 글자라 '를 붙인다 (숫자는 숫자로 넘긴다)", () => {
    expect(csvCell("-1")).toBe("'-1");
  });

  it("날짜·시각·보통 이름·빈 칸은 그대로다", () => {
    expect(csvRow(["2026-11-01", "09:00", "김영희", "", "활동지원"])).toBe("2026-11-01,09:00,김영희,,활동지원");
  });

  it("수식 글자가 가운데에 있는 값과 '로 시작하지만 수식 글자가 뒤따르지 않는 값은 그대로다", () => {
    expect(csvCell("김=영희")).toBe("김=영희");
    expect(csvCell("'abc")).toBe("'abc");
  });

  it("이미 '로 시작하고 수식 글자가 뒤따르는 값은 '를 하나 더 붙인다 (읽을 때 하나만 뗀다)", () => {
    expect(csvSafeText("'=x")).toBe("''=x");
  });

  it("내보낸 줄을 parseCSV로 읽으면 원래 값이 그대로 돌아온다", () => {
    const values = [
      "=1+1",
      '=HYPERLINK("http://x.test","눌러")',
      "+82-10",
      "-3시간 조정",
      "@SUM(A1)",
      "\t=탭",
      "\r=CR",
      "＝전각",
      "'=이미 붙은 값",
      "''=두 개",
      "'abc",
      "김=영희",
      "보통, 쉼표",
      "-1",
    ];
    const [row] = parseCSV(csvRow(values));
    expect(row).toEqual(values);
  });

  it("keepFormulaGuard면 '를 떼지 않는다 (계정 CSV)", () => {
    expect(parseCSV("'=abc,'-1", { keepFormulaGuard: true })).toEqual([["'=abc", "'-1"]]);
    expect(parseCSV("'=abc,'-1")).toEqual([["=abc", "-1"]]);
  });
});

describe("parseSchedulesFromCSV", () => {
  const clients = [{ id: "c1", name: "김영희" }] as Client[];
  const workers = [{ id: "w1", name: "박철수" }] as Worker[];

  it("parses valid rows and normalizes lenient date/time formats", () => {
    const csv = "날짜,대상자,서비스,지원인력,시작,종료,야간근무,메모\n2026.7.6,김영희,활동지원,박철수,9:00,12:00,,메모";
    const { valid, errors } = parseSchedulesFromCSV(csv, clients, workers);
    expect(errors).toEqual([]);
    expect(valid).toHaveLength(1);
    expect(valid[0]).toMatchObject({
      date: "2026-07-06",
      clientId: "c1",
      workerId: "w1",
      startTime: "09:00",
      endTime: "12:00",
      isOvernightEnd: false,
      note: "메모",
    });
  });

  it("accepts reordered columns and treats 익일종료/메모 as optional", () => {
    const csv = "지원인력,시작,종료,날짜,서비스,대상자\n박철수,22:00,08:00,2026-07-06,활동지원,김영희";
    const { valid, errors } = parseSchedulesFromCSV(csv, clients, workers);
    // 익일종료 열이 없으면 아니오 취급 → 22:00>=08:00이라 시간 오류가 떠야 한다
    expect(valid).toHaveLength(0);
    expect(errors[0].errors.join(" ")).toContain("익일종료를 '예'로");
  });

  it("accepts overnight rows when 익일종료 is 예 — 옛 템플릿의 야간근무 열도 같다", () => {
    for (const column of ["익일종료", "익일 종료", "야간근무"]) {
      const csv = `날짜,대상자,서비스,지원인력,시작,종료,${column}\n2026-07-06,김영희,활동지원,박철수,0:00,9:30,아니오\n2026-07-07,김영희,활동지원,박철수,22:00,8:00,예`;
      const { valid, errors } = parseSchedulesFromCSV(csv, clients, workers);
      expect(errors).toEqual([]);
      expect(valid.map((row) => [row.startTime, row.endTime, row.isOvernightEnd])).toEqual([["00:00", "09:30", false], ["22:00", "08:00", true]]);
    }
  });

  it("익일종료가 '예'인데 종료가 시작보다 늦으면 서버처럼 막는다", () => {
    const csv = "날짜,대상자,서비스,지원인력,시작,종료,익일종료\n2026-07-06,김영희,활동지원,박철수,09:00,12:00,예";
    const { valid, errors } = parseSchedulesFromCSV(csv, clients, workers);
    expect(valid).toHaveLength(0);
    expect(errors[0].errors).toEqual(["익일종료가 '예'이면 종료 시간이 시작 시간보다 일러야 합니다. 예: 22:00~07:00"]);
  });

  it("템플릿을 그대로 올리면 모두 통과한다", () => {
    const { valid, errors } = parseSchedulesFromCSV(generateScheduleTemplate(),
      [...clients, { id: "c2", name: "이철수" }] as Client[], [...workers, { id: "w2", name: "이영희" }] as Worker[]);
    expect(errors).toEqual([]);
    expect(valid).toHaveLength(2);
  });

  it("accepts overnight rows when 야간근무 is 예", () => {
    const csv = "날짜,대상자,서비스,지원인력,시작,종료,야간근무\n2026-07-06,김영희,활동지원,박철수,22:00,08:00,예";
    const { valid, errors } = parseSchedulesFromCSV(csv, clients, workers);
    expect(errors).toEqual([]);
    expect(valid[0].isOvernightEnd).toBe(true);
  });

  it("collects per-row errors for unknown names and bad dates", () => {
    const csv = "날짜,대상자,서비스,지원인력,시작,종료\n2026-02-30,없는사람,이상서비스,박철수,09:00,12:00";
    const { valid, errors } = parseSchedulesFromCSV(csv, clients, workers);
    expect(valid).toHaveLength(0);
    expect(errors).toHaveLength(1);
    expect(errors[0].errors.length).toBeGreaterThanOrEqual(3); // 날짜·대상자·서비스
  });

  it("reports missing required columns by name", () => {
    const csv = "날짜,대상자\n2026-07-06,김영희";
    const { errors } = parseSchedulesFromCSV(csv, clients, workers);
    expect(errors[0].errors[0]).toContain("서비스");
    expect(errors[0].errors[0]).toContain("지원인력");
  });
});

// A2-001 — 이름 키 Map은 같은 이름이면 뒤 항목이 앞 항목을 덮어, 동명이인의 근무·패턴이
// 오류 없이 엉뚱한 사람에게 들어갔다. CSV에는 id 열이 없으니 그 행을 오류로 내야 한다.
describe("CSV 동명이인 (A2-001)", () => {
  const clients = [{ id: "c1", name: "김영희" }, { id: "c2", name: "김영희" }, { id: "c3", name: "이철수" }] as Client[];
  const workers = [{ id: "w1", name: "박철수" }, { id: "w2", name: "박철수" }, { id: "w3", name: "최민수" }] as Worker[];

  it("근무 CSV: 대상자·지원인력 이름이 둘 이상이면 그 행을 동명이인 오류로 낸다", () => {
    const csv = [
      "날짜,대상자,서비스,지원인력,시작,종료",
      "2026-07-06,김영희,활동지원,최민수,09:00,12:00",
      "2026-07-07,이철수,활동지원,박철수,09:00,12:00",
      "2026-07-08,이철수,활동지원,최민수,09:00,12:00",
    ].join("\n");
    const { valid, errors } = parseSchedulesFromCSV(csv, clients, workers);
    expect(valid.map((row) => [row.lineNumber, row.clientId, row.workerId])).toEqual([[4, "c3", "w3"]]);
    expect(errors.map((error) => error.lineNumber)).toEqual([2, 3]);
    expect(errors[0].errors).toEqual([expect.stringMatching(/^동명이인 — 대상자 '김영희'이\(가\) 2명/)]);
    expect(errors[1].errors).toEqual([expect.stringMatching(/^동명이인 — 지원인력 '박철수'이\(가\) 2명/)]);
    expect(errors[0].errors[0]).toContain("구분자");
  });

  it("패턴 CSV: 동명이인 행은 통과시키지 않는다 (저장 단계가 이름으로 첫 사람을 고르므로)", () => {
    const csv = [
      "대상자,요일,서비스,지원인력,시작,종료,공휴일제외,야간근무",
      "김영희,월,활동지원,최민수,09:00,12:00,아니오,아니오",
      "이철수,화,활동지원,박철수,09:00,12:00,아니오,아니오",
      "이철수,수,활동지원,최민수,09:00,12:00,아니오,아니오",
    ].join("\n");
    const { valid, errors } = parsePatternsFromCSV(csv, clients, workers);
    expect(valid.map((row) => row.lineNumber)).toEqual([4]);
    expect(errors.map((error) => error.lineNumber)).toEqual([2, 3]);
    expect(errors[0].errors[0]).toMatch(/^동명이인 — 대상자 '김영희'/);
    expect(errors[1].errors[0]).toMatch(/^동명이인 — 지원인력 '박철수'/);
  });
});
