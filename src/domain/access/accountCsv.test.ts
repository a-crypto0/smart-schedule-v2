// src/domain/access/accountCsv.test.ts
import { describe, expect, it } from "vitest";
import { generateAccountTemplate, parseAccountsFromCSV } from "@/domain/access/accountCsv";
import { generateParseErrorReport } from "@/domain/shared/csv/core";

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

describe("parseAccountsFromCSV column-order-independent headers", () => {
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
});

describe("계정 CSV 비밀번호 (B5-019)", () => {
  it("오류 줄의 내용에는 비밀번호를 옮기지 않는다 — 오류 목록 파일에도 남지 않는다", () => {
    const csv = "이름,아이디,비밀번호,역할\n홍길동,hong01,Secret-777,관리인";
    const { valid, errors } = parseAccountsFromCSV(csv, []);
    expect(valid).toHaveLength(0);
    expect(errors[0].content).toBe("홍길동,hong01,(가림),관리인");
    expect(generateParseErrorReport(errors)).not.toContain("Secret-777");
  });

  it("열 순서가 달라도·같은 이름의 열이 둘이어도 비밀번호 열은 모두 가린다", () => {
    const csv = "역할,비밀번호,이름,아이디,비밀번호\nworker,first-777,홍길동,h!,second-777";
    const { errors } = parseAccountsFromCSV(csv, []);
    expect(errors[0].content).toBe("worker,(가림),홍길동,h!,(가림)");
  });

  it("비어 있는 비밀번호 칸은 그대로 비워 둔다 (그게 오류 이유다)", () => {
    const { errors } = parseAccountsFromCSV("이름,아이디,비밀번호,역할\n홍길동,hong01,,worker", []);
    expect(errors[0].content).toBe("홍길동,hong01,,worker");
    expect(errors[0].errors).toContain("비밀번호는 6자 이상이어야 합니다.");
  });

  it("비밀번호는 적은 글자 그대로 받는다 — 수식 무해화 '를 떼지 않는다", () => {
    const { valid, errors } = parseAccountsFromCSV("이름,아이디,비밀번호,역할\n홍길동,hong01,'=abc123,worker", []);
    expect(errors).toEqual([]);
    expect(valid[0].password).toBe("'=abc123");
  });

  it("템플릿을 고치지 않고 올리면 계정이 하나도 생기지 않는다 (알려진 비밀번호 없음)", () => {
    const template = generateAccountTemplate();
    const { valid, errors } = parseAccountsFromCSV(template, []);
    expect(valid).toEqual([]);
    expect(errors).toHaveLength(3);
    for (const error of errors) expect(error.errors).toContain("비밀번호는 6자 이상이어야 합니다.");
    expect(template).not.toMatch(/password/i);
  });

  it("템플릿 예시 줄에 관리자 계정은 없다", () => {
    const rows = generateAccountTemplate().replace(/^\uFEFF/, "").split("\n").slice(1);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row).not.toMatch(/admin|관리자/);
  });
});
