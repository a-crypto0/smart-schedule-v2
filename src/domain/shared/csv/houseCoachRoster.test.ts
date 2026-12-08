// src/domain/shared/csv/houseCoachRoster.test.ts
import { describe, expect, it } from "vitest";
import { parseHouseCoachRosterCSV, generateHouseCoachRosterTemplate } from "@/domain/shared/csv/houseCoachRoster";
import type { Worker, HouseCoachShiftPreset } from "@/types";

const coaches = [
  { id: "c1", name: "김코치" },
  { id: "c2", name: "이코치" },
] as unknown as Worker[];

const presets: HouseCoachShiftPreset[] = [
  { code: "N10", startTime: "20:00", endTime: "09:00", isOvernightEnd: true, breakMinutes: 180, nightBreakMinutes: 180 },
  { code: "M10", startTime: "09:00", endTime: "20:00", isOvernightEnd: false, breakMinutes: 60, nightBreakMinutes: 0 },
];

describe("parseHouseCoachRosterCSV", () => {
  it("parses work codes into dated cells", () => {
    const csv = "코치,1,2,3\n김코치,N10,,M10";
    const { valid, errors } = parseHouseCoachRosterCSV(csv, coaches, presets, 2026, 7);
    expect(errors).toHaveLength(0);
    expect(valid).toHaveLength(2);
    expect(valid[0]).toMatchObject({ coachId: "c1", date: "2026-07-01", kind: "work" });
    expect(valid[0].preset?.code).toBe("N10");
    expect(valid[1]).toMatchObject({ date: "2026-07-03", kind: "work" });
    expect(valid[1].preset?.code).toBe("M10");
  });

  it("accepts weekday-annotated day headers like '1(수)'", () => {
    const csv = "코치,1(수),2(목)\n김코치,N10,주휴";
    const { valid, errors } = parseHouseCoachRosterCSV(csv, coaches, presets, 2026, 7);
    expect(errors).toHaveLength(0);
    expect(valid.map((c) => c.date)).toEqual(["2026-07-01", "2026-07-02"]);
    expect(valid[1].kind).toBe("weeklyRest");
  });

  it("parses 주휴/연차 markers and education hours", () => {
    const csv = "코치,1,2,3\n이코치,주휴,연차,교육3";
    const { valid, errors } = parseHouseCoachRosterCSV(csv, coaches, presets, 2026, 7);
    expect(errors).toHaveLength(0);
    expect(valid[0].kind).toBe("weeklyRest");
    expect(valid[1].kind).toBe("annualLeave");
    expect(valid[2]).toMatchObject({ kind: "education", educationMinutes: 180 });
  });

  it("strips the display '공' (holiday) prefix before matching a code", () => {
    const csv = "코치,1\n김코치,공N10";
    const { valid, errors } = parseHouseCoachRosterCSV(csv, coaches, presets, 2026, 7);
    expect(errors).toHaveLength(0);
    expect(valid[0].preset?.code).toBe("N10");
  });

  it("reports unknown codes with the day number", () => {
    const csv = "코치,1,2\n김코치,ZZZ,N10";
    const { valid, errors } = parseHouseCoachRosterCSV(csv, coaches, presets, 2026, 7);
    expect(valid).toHaveLength(1);
    expect(errors).toHaveLength(1);
    expect(errors[0].errors[0]).toContain("1일");
    expect(errors[0].errors[0]).toContain("ZZZ");
  });

  it("동명이인 코치 행은 마지막 사람으로 찍지 않고 오류로 낸다 (A2-001)", () => {
    const withHomonym = [...coaches, { id: "c3", name: "김코치" }] as unknown as Worker[];
    const csv = "코치,1,2\n김코치,N10,\n이코치,,M10";
    const { valid, errors } = parseHouseCoachRosterCSV(csv, withHomonym, presets, 2026, 7);
    expect(valid.map((cell) => [cell.coachId, cell.date])).toEqual([["c2", "2026-07-02"]]);
    expect(errors).toHaveLength(1);
    expect(errors[0].lineNumber).toBe(2);
    expect(errors[0].errors[0]).toMatch(/^동명이인 — 주거코치 '김코치'이\(가\) 2명/);
  });

  it("reports unknown coach names", () => {
    const csv = "코치,1\n박없음,N10";
    const { valid, errors } = parseHouseCoachRosterCSV(csv, coaches, presets, 2026, 7);
    expect(valid).toHaveLength(0);
    expect(errors[0].errors[0]).toContain("박없음");
  });

  it("ignores days outside the month and requires a date header", () => {
    const noDates = parseHouseCoachRosterCSV("코치,a,b\n김코치,N10", coaches, presets, 2026, 7);
    expect(noDates.valid).toHaveLength(0);
    expect(noDates.errors[0].errors[0]).toContain("날짜");

    // 2026-02 has 28 days → day 30 column is dropped
    const outOfRange = parseHouseCoachRosterCSV("코치,28,30\n김코치,N10,M10", coaches, presets, 2026, 2);
    expect(outOfRange.valid.map((c) => c.date)).toEqual(["2026-02-28"]);
  });

  it("requires education entries to include an hour count", () => {
    const csv = "코치,1\n김코치,교육";
    const { valid, errors } = parseHouseCoachRosterCSV(csv, coaches, presets, 2026, 7);
    expect(valid).toHaveLength(0);
    expect(errors[0].errors[0]).toContain("교육");
  });
});

describe("generateHouseCoachRosterTemplate", () => {
  it("prefills coach rows and dated headers for the month", () => {
    const csv = generateHouseCoachRosterTemplate(coaches, 2026, 7);
    const lines = csv.replace(/^﻿/, "").split("\n");
    expect(lines[0].startsWith("코치,1(수),2(목)")).toBe(true);
    // July 2026 has 31 days → 1 coach column + 31 day columns
    expect(lines[0].split(",")).toHaveLength(32);
    expect(lines[1].startsWith("김코치,")).toBe(true);
    expect(lines).toHaveLength(3); // header + 2 coaches
  });

  it("falls back to a placeholder row when there are no coaches", () => {
    const csv = generateHouseCoachRosterTemplate([], 2026, 7);
    const lines = csv.replace(/^﻿/, "").split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("코치이름을");
  });
});

describe("generateHouseCoachRosterTemplate — 수식 무해화 (B5-008)", () => {
  const tricky = [{ id: "k1", name: "=김코치" }, { id: "k2", name: "박,코치" }] as unknown as Worker[];

  it("수식 글자로 시작하는 이름에 '를 붙이고 쉼표가 든 이름은 감싼다", () => {
    const lines = generateHouseCoachRosterTemplate(tricky, 2026, 7).split("\n");
    expect(lines[1].startsWith("'=김코치,")).toBe(true);
    expect(lines[2].startsWith('"박,코치",')).toBe(true);
    // 칸 수는 머리줄과 같다(이름 + 31일)
    expect(lines[1].split(",")).toHaveLength(32);
  });

  it("내려받은 템플릿을 채워 올리면 이름이 그대로 맞는다", () => {
    const template = generateHouseCoachRosterTemplate(tricky, 2026, 7);
    const filled = template.replace("'=김코치,", "'=김코치,연차").replace('"박,코치",', '"박,코치",주휴');
    const { valid, errors } = parseHouseCoachRosterCSV(filled, tricky, presets, 2026, 7);
    expect(errors).toEqual([]);
    expect(valid.map((cell) => [cell.coachId, cell.coachName, cell.date, cell.kind])).toEqual([
      ["k1", "=김코치", "2026-07-01", "annualLeave"],
      ["k2", "박,코치", "2026-07-01", "weeklyRest"],
    ]);
  });
});
