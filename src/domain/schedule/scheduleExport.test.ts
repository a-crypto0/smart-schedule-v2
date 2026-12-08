// src/domain/schedule/scheduleExport.test.ts
import { describe, expect, it } from "vitest";
import { buildScheduleCsv, getScheduleCsvFileName, SCHEDULE_CSV_HEADER } from "@/domain/schedule/scheduleExport";
import { parseSchedulesFromCSV } from "@/domain/schedule/scheduleCsv";
import type { Client, Schedule, HouseCoachShift, Worker } from "@/types";

const schedule = (over: Partial<Schedule>): Schedule => ({
  id: "s1",
  date: "2026-07-06",
  clientId: "c1",
  clientName: "김영희",
  service: "활동지원",
  workerId: "w1",
  workerName: "박철수",
  startTime: "09:00",
  endTime: "12:00",
  hours: 3,
  note: "",
  createdBy: "u",
  updatedBy: "u",
  createdAt: "",
  updatedAt: "",
  ...over,
});

describe("buildScheduleCsv", () => {
  it("starts with a UTF-8 BOM and the header row", () => {
    const csv = buildScheduleCsv([]);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv.slice(1).split("\n")[0]).toBe(SCHEDULE_CSV_HEADER.join(","));
  });

  it("renders schedule fields including 요일, 가산, 익일종료", () => {
    const csv = buildScheduleCsv([
      schedule({ bonusHours: 1.5, isOvernightEnd: true, note: "야간" }),
    ]);
    const line = csv.split("\n")[1];
    // 2026-07-06은 월요일
    expect(line).toBe("2026-07-06,월,근무,김영희,활동지원,박철수,09:00,12:00,예,,3,1.5,야간");
  });

  it("marks 2인 동시 지원 in its own column", () => {
    const line = buildScheduleCsv([schedule({ pairSupport: true })]).split("\n")[1];
    expect(line).toBe("2026-07-06,월,근무,김영희,활동지원,박철수,09:00,12:00,,예,3,,");
  });

  it("quotes fields containing commas or quotes", () => {
    const csv = buildScheduleCsv([schedule({ note: '특이, "사항"' })]);
    expect(csv).toContain('"특이, ""사항"""');
  });

  it("merges coach shifts and sorts by date then start time", () => {
    const coach: HouseCoachShift = {
      id: "h1", coachId: "k1", coachName: "이코치",
      date: "2026-07-05", startTime: "22:00", endTime: "08:00",
      isOvernightEnd: true, note: "",
      createdBy: "u", updatedBy: "u", createdAt: "", updatedAt: "",
    };
    const csv = buildScheduleCsv(
      [schedule({ date: "2026-07-06" }), schedule({ id: "s2", date: "2026-07-05", startTime: "08:00" })],
      [coach],
    );
    const lines = csv.split("\n").slice(1);
    expect(lines[0]).toContain("2026-07-05,일,근무");
    expect(lines[1]).toContain("2026-07-05,일,주거코치 근무,,주거코치 근무,");
    expect(lines[2]).toContain("2026-07-06,월,근무");
  });
});

describe("buildScheduleCsv — 수식 무해화·자릿수 (B5-008 · A2-022)", () => {
  it("메모가 =로 시작하면 '를 붙인다", () => {
    const line = buildScheduleCsv([schedule({ note: "=1+1" })]).split("\n")[1];
    expect(line.split(",").at(-1)).toBe("'=1+1");
  });

  it("대상자·지원인력 이름과 주거코치 메모도 같은 규칙이다", () => {
    const coach: HouseCoachShift = {
      id: "h1", coachId: "k1", coachName: "+코치",
      date: "2026-07-07", startTime: "22:00", endTime: "08:00",
      isOvernightEnd: true, note: "@메모",
      createdBy: "u", updatedBy: "u", createdAt: "", updatedAt: "",
    };
    const lines = buildScheduleCsv([schedule({ clientName: "-김영희", workerName: "@박철수" })], [coach]).split("\n");
    expect(lines[1]).toBe("2026-07-06,월,근무,'-김영희,활동지원,'@박철수,09:00,12:00,,,3,,");
    expect(lines[2]).toBe("2026-07-07,화,주거코치 근무,,주거코치 근무,'+코치,22:00,08:00,예,,,,'@메모");
  });

  it("시간·가산은 소수 둘째 자리까지 숫자로 쓴다", () => {
    const line = buildScheduleCsv([schedule({ hours: 4 / 3, bonusHours: 2 / 3 })]).split("\n")[1];
    expect(line).toBe("2026-07-06,월,근무,김영희,활동지원,박철수,09:00,12:00,,,1.33,0.67,");
  });

  it("내보낸 근무표를 근무 CSV로 다시 올리면 이름·메모가 그대로 돌아온다", () => {
    const clients = [{ id: "c1", name: "-김영희" }] as Client[];
    const workers = [{ id: "w1", name: "=박철수" }] as Worker[];
    const csv = buildScheduleCsv([schedule({ clientName: "-김영희", workerName: "=박철수", note: '=HYPERLINK("x")' })]);
    const { valid, errors } = parseSchedulesFromCSV(csv, clients, workers);
    expect(errors).toEqual([]);
    expect(valid).toHaveLength(1);
    expect(valid[0]).toMatchObject({ clientId: "c1", workerId: "w1", note: '=HYPERLINK("x")' });
  });
});

describe("getScheduleCsvFileName", () => {
  it("zero-pads the month", () => {
    expect(getScheduleCsvFileName(2026, 7)).toBe("근무표-2026-07.csv");
  });
});
