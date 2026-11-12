import { describe, expect, it } from "vitest";
import { buildScheduleCsv, getScheduleCsvFileName, SCHEDULE_CSV_HEADER } from "@/domain/schedule/scheduleExport";
import type { Schedule, HouseCoachShift } from "@/types";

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
    expect(line).toBe("2026-07-06,월,근무,김영희,활동지원,박철수,09:00,12:00,예,,,3,1.5,야간");
  });

  it("marks 2인 동시 지원 in its own column", () => {
    const line = buildScheduleCsv([schedule({ pairSupport: true })]).split("\n")[1];
    expect(line).toBe("2026-07-06,월,근무,김영희,활동지원,박철수,09:00,12:00,,예,,3,,");
  });

  it("writes the designated break window in the 휴게 column", () => {
    const line = buildScheduleCsv([schedule({
      service: "돌봄코치", startTime: "21:00", endTime: "06:00", isOvernightEnd: true,
      breakStart: "01:00", breakEnd: "03:00", hours: 7, bonusHours: 3,
    })]).split("\n")[1];
    expect(line).toBe("2026-07-06,월,근무,김영희,돌봄코치,박철수,21:00,06:00,예,,01:00~03:00,7,3,");
    expect(SCHEDULE_CSV_HEADER.indexOf("휴게")).toBe(SCHEDULE_CSV_HEADER.indexOf("2인지원") + 1);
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
    expect(lines[1]).toContain("2026-07-05,일,주거코치");
    // 주거코치 줄도 머리줄과 칸 수가 같다(휴게 칸은 비어 있다)
    expect(lines[1].split(",")).toHaveLength(SCHEDULE_CSV_HEADER.length);
    expect(lines[2]).toContain("2026-07-06,월,근무");
  });
});

describe("getScheduleCsvFileName", () => {
  it("zero-pads the month", () => {
    expect(getScheduleCsvFileName(2026, 7)).toBe("근무표-2026-07.csv");
  });
});
