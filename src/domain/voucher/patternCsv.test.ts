// src/domain/voucher/patternCsv.test.ts
// 반복 패턴 CSV — 패턴 창의 공휴일 세 선택지(요일대로·공휴일 제외·공휴일만)와 익일종료를 적을 수 있고(사용자 요청 2026-12-16),
// 엑셀이 앞자리 0을 뗀 시각(9:00)도 받는다. 옛 템플릿(`공휴일제외` 예/아니오·`야간근무`)으로 만든 파일도 그대로 읽는다.
import { describe, expect, it } from "vitest";
import { generatePatternTemplate, parsePatternsFromCSV } from "@/domain/voucher/patternCsv";
import type { Client, Worker } from "@/types";

const clients = [{ id: "c1", name: "김영희" }, { id: "c2", name: "이철수" }] as Client[];
const workers = [{ id: "w1", name: "박철수" }, { id: "w2", name: "이영희" }] as Worker[];
const HEADER = "대상자,요일,서비스,지원인력,시작,종료,공휴일,익일종료,메모";

const parse = (rows: string[], header = HEADER) => parsePatternsFromCSV([header, ...rows].join("\n"), clients, workers);

describe("parsePatternsFromCSV", () => {
  it("공휴일 칸은 패턴 창의 세 선택지를 받는다(띄어쓰기 무시) — 비우면 요일대로", () => {
    const { valid, errors } = parse([
      "김영희,월,활동지원,박철수,09:00,12:00,요일대로,아니오,",
      "김영희,화,활동지원,박철수,09:00,12:00,공휴일 제외,아니오,",
      "김영희,수,활동지원,박철수,09:00,12:00,공휴일제외,아니오,",
      "김영희,월화수목금토일,활동지원,박철수,09:00,12:00,공휴일만,아니오,",
      "김영희,목,활동지원,박철수,09:00,12:00,,,",
    ]);
    expect(errors).toEqual([]);
    expect(valid.map((row) => row.holidayPolicy)).toEqual(["include", "exclude", "exclude", "only", "include"]);
  });

  it("공휴일 칸에 다른 말을 적으면 고를 수 있는 말을 알려 준다", () => {
    const { valid, errors } = parse(["김영희,월,활동지원,박철수,09:00,12:00,공휴일포함,아니오,"]);
    expect(valid).toEqual([]);
    expect(errors[0].errors).toEqual(["공휴일은 '요일대로'·'공휴일 제외'·'공휴일만' 중 하나여야 합니다(비워두면 요일대로)."]);
  });

  it("익일종료가 '예'면 자정을 넘기는 패턴이다 — 비우면 아니오", () => {
    const { valid, errors } = parse([
      "김영희,토,활동지원,박철수,22:00,07:00,요일대로,예,",
      "김영희,일,활동지원,박철수,09:00,12:00,요일대로,,",
    ]);
    expect(errors).toEqual([]);
    expect(valid.map((row) => [row.startTime, row.endTime, row.isOvernightEnd])).toEqual([
      ["22:00", "07:00", true], ["09:00", "12:00", false],
    ]);
  });

  it("시간 방향이 익일종료와 맞지 않으면 서버처럼 막는다", () => {
    const { valid, errors } = parse([
      "김영희,월,활동지원,박철수,22:00,07:00,요일대로,아니오,",
      "김영희,화,활동지원,박철수,09:00,12:00,요일대로,예,",
      "김영희,수,활동지원,박철수,09:00,09:00,요일대로,아니오,",
      "김영희,목,활동지원,박철수,09:00,12:00,요일대로,모름,",
    ]);
    expect(valid).toEqual([]);
    expect(errors.map((error) => error.errors)).toEqual([
      ["종료 시간은 시작 시간보다 이후여야 합니다. 자정을 넘기면 익일종료를 '예'로 적어주세요."],
      ["익일종료가 '예'이면 종료 시간이 시작 시간보다 일러야 합니다. 예: 22:00~07:00"],
      ["종료 시간은 시작 시간보다 이후여야 합니다. 자정을 넘기면 익일종료를 '예'로 적어주세요."],
      ["익일종료는 '예' 또는 '아니오'(비워두면 아니오)여야 합니다."],
    ]);
  });

  it("엑셀이 앞자리 0을 뗀 시각(0:00~9:59)과 다른 시각 표기도 HH:MM으로 받는다", () => {
    const { valid, errors } = parse([
      "김영희,월,활동지원,박철수,0:00,9:59,요일대로,아니오,",
      "김영희,화,활동지원,박철수,8:30:00,오전 9:30,요일대로,아니오,",
      "김영희,수,활동지원,박철수,오후 10:00,7:00 AM,요일대로,예,",
      "김영희,목,활동지원,박철수,900,1230,요일대로,아니오,",
    ]);
    expect(errors).toEqual([]);
    expect(valid.map((row) => `${row.startTime}~${row.endTime}`)).toEqual([
      "00:00~09:59", "08:30~09:30", "22:00~07:00", "09:00~12:30",
    ]);
  });

  it("시각이 아니면 그 칸을 짚는다", () => {
    const { errors } = parse(["김영희,월,활동지원,박철수,9시,25:00,요일대로,아니오,"]);
    expect(errors[0].errors).toEqual([
      "시작 시간 형식이 올바르지 않습니다. 예: 09:00",
      "종료 시간 형식이 올바르지 않습니다. 예: 18:00",
    ]);
  });

  it("옛 템플릿(공휴일제외 예/아니오 · 야간근무)도 그대로 읽는다", () => {
    const { valid, errors } = parse([
      "김영희,월,활동지원,박철수,09:00,12:00,예,아니오,",
      "김영희,화,활동지원,박철수,22:00,07:00,아니오,예,",
    ], "대상자,요일,서비스,지원인력,시작,종료,공휴일제외,야간근무,메모");
    expect(errors).toEqual([]);
    expect(valid.map((row) => [row.holidayPolicy, row.isOvernightEnd])).toEqual([["exclude", false], ["include", true]]);
  });

  it("머리줄을 '익일 종료'처럼 띄어 적어도 같은 열이다", () => {
    const { valid, errors } = parse(["김영희,월,활동지원,박철수,22:00,07:00,공휴일 만,예,"],
      "대상자,요일,서비스,지원인력,시작,종료,공 휴 일,익일 종료,메모");
    expect(errors).toEqual([]);
    expect(valid[0]).toMatchObject({ holidayPolicy: "only", isOvernightEnd: true });
  });

  it("템플릿을 그대로 올리면 세 줄 모두 통과하고, 세 공휴일 선택지·익일종료를 보여 준다", () => {
    const { valid, errors } = parsePatternsFromCSV(generatePatternTemplate(), clients, workers);
    expect(errors).toEqual([]);
    expect(valid.map((row) => [row.holidayPolicy, row.isOvernightEnd])).toEqual([
      ["exclude", false], ["include", false], ["only", true],
    ]);
  });
});
