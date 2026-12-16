// src/domain/shared/csv/headerErrors.test.ts
// 열 이름으로 찾는 CSV 세 종류(계정·패턴·근무)의 머리줄 처리 — 빈 파일, 필수 열 누락, 열 순서·선택 열.
// 세 파서가 "필수 열 없음" 오류 블록과 열 찾기(col)를 복사해 두던 것을 core 하나로 묶기 전 동작을 고정한다(B2-011).
// 열 순서는 작은 시드 난수로 섞어(외부 의존 없이) 같은 행이 어떤 순서로 와도 같은 결과인지 본다.
import { describe, expect, it } from "vitest";
import { parseAccountsFromCSV } from "@/domain/access/accountCsv";
import { parsePatternsFromCSV } from "@/domain/voucher/patternCsv";
import { parseSchedulesFromCSV } from "@/domain/schedule/scheduleCsv";
import type { Client, Worker } from "@/types";

const clients = [{ id: "c1", name: "김영희" }] as Client[];
const workers = [{ id: "w1", name: "박철수" }] as Worker[];

type Parse = (text: string) => { valid: unknown[]; errors: unknown[] };

/**
 * 머리줄 오류에 싣는 첫 줄. 계정 CSV만 열 이름으로 알아본 칸 말고는 가린다 — 머리줄 없이 계정부터 적은 파일이면
 * 첫 줄이 곧 계정이라 비밀번호가 오류 목록에 남는다(B5-019).
 */
const ECHO_HEADER = (header: string[]) => header.join(",");

const PARSERS: Array<{
  name: string; parse: Parse; required: string[]; optional: string[]; row: Record<string, string>;
  headerContent: (header: string[], required: string[]) => string;
}> = [
  {
    name: "계정",
    parse: (text) => parseAccountsFromCSV(text, []),
    required: ["이름", "아이디", "비밀번호", "역할"],
    optional: [],
    row: { 이름: "홍길동", 아이디: "hong1", 비밀번호: "pass1234", 역할: "지원인력" },
    headerContent: (header, required) => header.map((cell) => (required.includes(cell) ? cell : "(가림)")).join(","),
  },
  {
    name: "패턴",
    parse: (text) => parsePatternsFromCSV(text, clients, workers),
    required: ["대상자", "요일", "서비스", "지원인력", "시작", "종료"],
    optional: ["공휴일", "익일종료", "메모"],
    row: { 대상자: "김영희", 요일: "월수", 서비스: "활동지원", 지원인력: "박철수", 시작: "09:00", 종료: "12:00", 공휴일: "공휴일 제외", 익일종료: "아니오", 메모: "메모1" },
    headerContent: ECHO_HEADER,
  },
  {
    name: "근무",
    parse: (text) => parseSchedulesFromCSV(text, clients, workers),
    required: ["날짜", "대상자", "서비스", "지원인력", "시작", "종료"],
    optional: ["익일종료", "메모"],
    row: { 날짜: "2026-07-06", 대상자: "김영희", 서비스: "활동지원", 지원인력: "박철수", 시작: "09:00", 종료: "12:00", 익일종료: "아니오", 메모: "메모1" },
    headerContent: ECHO_HEADER,
  },
];

/** mulberry32 — 시드가 같으면 같은 순서를 낸다. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle<T>(items: T[], next: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

describe.each(PARSERS)("$name CSV 머리줄", ({ parse, required, optional, row, headerContent }) => {
  it("빈 파일은 'CSV 형식이 잘못되었습니다.' 한 줄 오류다", () => {
    expect(parse("")).toEqual({ valid: [], errors: [{ lineNumber: 1, content: "", errors: ["CSV 형식이 잘못되었습니다."] }] });
  });

  it("필수 열이 빠지면 빠진 열을 순서대로 적고 머리줄을 싣는다(계정은 모르는 칸을 가린다)", () => {
    const header = ["번호", ...required.slice(1, -1)];
    const result = parse(`${header.join(",")}\n1,2`);
    expect(result).toEqual({
      valid: [],
      errors: [{
        lineNumber: 1,
        content: headerContent(header, required),
        errors: [`필수 열이 없습니다: ${[required[0], required.at(-1)].join(", ")} (열 순서는 상관없습니다)`],
      }],
    });
  });

  it("열 순서를 섞어도(선택 열은 있거나 없거나) 결과가 같다", () => {
    const next = seeded(20261117);
    const columns = [...required, ...optional];
    const baseline = parse(`${columns.join(",")}\n${columns.map((c) => row[c]).join(",")}`);
    expect(baseline.errors).toEqual([]);
    expect(baseline.valid).toHaveLength(1);
    for (let round = 0; round < 25; round++) {
      const order = shuffle(columns, next);
      expect(parse(`${order.join(",")}\n${order.map((c) => row[c]).join(",")}`)).toEqual(baseline);
    }
    if (optional.length > 0) {
      // 선택 열을 모두 빼면 빈 값으로 읽는다 — 머리줄 오류가 아니다.
      const order = shuffle(required, next);
      const result = parse(`${order.join(",")}\n${order.map((c) => row[c]).join(",")}`);
      expect(result.errors).toEqual([]);
      expect(result.valid).toHaveLength(1);
    }
  });

  it("머리줄의 띄어쓰기는 무시한다(엑셀에서 '익일 종료'처럼 띄어 적어도 같은 열)", () => {
    const spaced = required.map((c) => c.split("").join(" "));
    const plain = parse(`${required.join(",")}\n${required.map((c) => row[c]).join(",")}`);
    expect(parse(`${spaced.join(",")}\n${required.map((c) => row[c]).join(",")}`)).toEqual(plain);
  });

  it("머리줄 앞뒤 공백은 무시하고 같은 이름이 두 번이면 앞의 열을 쓴다", () => {
    const header = required.map((c) => ` ${c} `);
    const dup = [...header, required[0]];
    const values = [...required.map((c) => row[c]), "다른값"];
    const plain = parse(`${required.join(",")}\n${required.map((c) => row[c]).join(",")}`);
    expect(parse(`${dup.join(",")}\n${values.join(",")}`)).toEqual(plain);
  });
});
