// src/domain/access/accountCsv.test.ts
import { describe, expect, it } from "vitest";
import { parseAccountsFromCSV } from "@/domain/access/accountCsv";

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
