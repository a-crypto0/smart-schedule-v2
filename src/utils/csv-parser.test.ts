import { describe, expect, it } from "vitest";
import {
  parseCSV,
  parseAccountsFromCSV,
  parseClientsFromCSV,
  parsePatternsFromCSV,
  generateParseErrorReport,
} from "./csv-parser";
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

describe("parseAccountsFromCSV with quoted fields", () => {
  it("accepts a password containing a comma when quoted", () => {
    const csv = '이름,아이디,비밀번호,역할\n홍길동,hong01,"pa,ss123",staff';
    const { valid, errors } = parseAccountsFromCSV(csv, []);
    expect(errors).toEqual([]);
    expect(valid).toHaveLength(1);
    expect(valid[0]).toMatchObject({
      name: "홍길동",
      loginId: "hong01",
      password: "pa,ss123",
      roles: ["staff"],
    });
  });
});

describe("parseAccountsFromCSV with multiple roles", () => {
  it("parses slash-separated roles into a normalized roles array", () => {
    const csv = "이름,아이디,비밀번호,역할\n박준호,park789,password789,coach/worker";
    const { valid, errors } = parseAccountsFromCSV(csv, []);
    expect(errors).toEqual([]);
    expect(valid).toHaveLength(1);
    // 우선순위 순서(coach 가 worker 보다 앞)로 정규화
    expect(valid[0].roles).toEqual(["coach", "worker"]);
  });

  it("rejects an unknown role token", () => {
    const csv = "이름,아이디,비밀번호,역할\n김철수,kim123,password123,coach/manager";
    const { valid, errors } = parseAccountsFromCSV(csv, []);
    expect(valid).toHaveLength(0);
    expect(errors).toHaveLength(1);
  });

  it("accepts Korean role labels", () => {
    const csv = "이름,아이디,비밀번호,역할\n박준호,park789,password789,주거코치/지원인력\n이영희,lee456,password456,사회복지사";
    const { valid, errors } = parseAccountsFromCSV(csv, []);
    expect(errors).toEqual([]);
    expect(valid).toHaveLength(2);
    expect(valid[0].roles).toEqual(["coach", "worker"]);
    expect(valid[1].roles).toEqual(["staff"]);
  });
});

describe("column-order-independent headers", () => {
  it("parses accounts when columns are reordered with extra columns", () => {
    const csv = "역할,비고,이름,비밀번호,아이디\nworker,메모,홍길동,password1,hong01";
    const { valid, errors } = parseAccountsFromCSV(csv, []);
    expect(errors).toEqual([]);
    expect(valid).toHaveLength(1);
    expect(valid[0]).toMatchObject({ name: "홍길동", loginId: "hong01", password: "password1" });
  });

  it("reports missing required account columns by name", () => {
    const csv = "이름,아이디\n홍길동,hong01";
    const { valid, errors } = parseAccountsFromCSV(csv, []);
    expect(valid).toHaveLength(0);
    expect(errors).toHaveLength(1);
    expect(errors[0].errors[0]).toContain("비밀번호");
    expect(errors[0].errors[0]).toContain("역할");
  });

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

describe("generateParseErrorReport", () => {
  it("produces a BOM-prefixed CSV with one row per error", () => {
    const report = generateParseErrorReport([
      { lineNumber: 2, content: 'a,"b',
        errors: ["이름은 필수입니다.", "역할이 올바르지 않습니다."] },
    ]);
    expect(report.startsWith("﻿줄번호,내용,오류")).toBe(true);
    expect(report).toContain('2,"a,""b","이름은 필수입니다. / 역할이 올바르지 않습니다."');
  });
});
