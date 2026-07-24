import { describe, expect, it } from "vitest";
import { buildTodoIcs, toIcsUtc, type IcsTodo } from "@/domain/notifications/ics";

const NOW = Date.UTC(2026, 6, 24, 0, 0, 0); // 2026-07-24T00:00:00Z

describe("buildTodoIcs", () => {
  it("emits a valid VCALENDAR wrapper", () => {
    const ics = buildTodoIcs([], { nowMs: NOW });
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("VERSION:2.0");
    expect(ics).toContain("END:VCALENDAR");
    expect(ics.endsWith("\r\n")).toBe(true);
  });

  it("renders a timed event in UTC converted from KST", () => {
    const todo: IcsTodo = { id: "t1", date: "2026-07-24", content: "회의", clientName: "홍길동", startTime: "09:00", endTime: "10:00" };
    const ics = buildTodoIcs([todo], { nowMs: NOW });
    // 09:00 KST == 00:00 UTC, 10:00 KST == 01:00 UTC
    expect(ics).toContain("DTSTART:20260724T000000Z");
    expect(ics).toContain("DTEND:20260724T010000Z");
    expect(ics).toContain("UID:t1@smart-schedule");
    expect(ics).toContain("SUMMARY:홍길동 · 회의");
  });

  it("renders an all-day event when there is no start time (exclusive DTEND)", () => {
    const todo: IcsTodo = { id: "t2", date: "2026-07-24", content: "서류 제출" };
    const ics = buildTodoIcs([todo], { nowMs: NOW });
    expect(ics).toContain("DTSTART;VALUE=DATE:20260724");
    expect(ics).toContain("DTEND;VALUE=DATE:20260725");
  });

  it("defaults to a 1-hour event when only start time is given", () => {
    const todo: IcsTodo = { id: "t3", date: "2026-07-24", content: "전화", startTime: "14:00" };
    const ics = buildTodoIcs([todo], { nowMs: NOW });
    expect(ics).toContain("DTSTART:20260724T050000Z"); // 14:00 KST == 05:00 UTC
    expect(ics).toContain("DTEND:20260724T060000Z");
  });

  it("escapes special characters in text", () => {
    const todo: IcsTodo = { id: "t4", date: "2026-07-24", content: "A; B, C\\D" };
    const ics = buildTodoIcs([todo], { nowMs: NOW });
    expect(ics).toContain("SUMMARY:A\\; B\\, C\\\\D");
  });

  it("toIcsUtc formats UTC compactly", () => {
    expect(toIcsUtc(Date.UTC(2026, 0, 2, 3, 4, 5))).toBe("20260102T030405Z");
  });
});
