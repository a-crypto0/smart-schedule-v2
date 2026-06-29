import { describe, expect, it } from "vitest";
import { parseCSV, parseAccountsFromCSV } from "./csv-parser";
import { HOUSE_COACH_ENABLED } from "@/constants";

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
    // 주거코치 숨김 상태에서도 유효한 staff/worker 조합으로 다중 역할 파싱을 검증
    const csv = "이름,아이디,비밀번호,역할\n박준호,park789,password789,staff/worker";
    const { valid, errors } = parseAccountsFromCSV(csv, []);
    expect(errors).toEqual([]);
    expect(valid).toHaveLength(1);
    // 우선순위 순서(staff 가 worker 보다 앞)로 정규화
    expect(valid[0].roles).toEqual(["staff", "worker"]);
  });

  it("rejects an unknown role token", () => {
    const csv = "이름,아이디,비밀번호,역할\n김철수,kim123,password123,worker/manager";
    const { valid, errors } = parseAccountsFromCSV(csv, []);
    expect(valid).toHaveLength(0);
    expect(errors).toHaveLength(1);
  });

  it("주거코치(coach) 토큰은 숨김 상태에서 거부, 노출 상태에서 허용", () => {
    const csv = "이름,아이디,비밀번호,역할\n박준호,park789,password789,coach/worker";
    const { valid, errors } = parseAccountsFromCSV(csv, []);
    if (HOUSE_COACH_ENABLED) {
      expect(errors).toEqual([]);
      expect(valid).toHaveLength(1);
      expect(valid[0].roles).toEqual(["coach", "worker"]);
    } else {
      // coach 는 허용 역할에서 빠져 무효 토큰으로 처리되어 행 전체가 거부된다
      expect(valid).toHaveLength(0);
      expect(errors).toHaveLength(1);
    }
  });
});
