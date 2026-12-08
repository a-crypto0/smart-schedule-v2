// src/features/calendar/components/helpers/calendar-legacy-print.test.ts
import { describe, expect, it } from "vitest";
import type { Schedule } from "@/types";
import { buildLegacyPrintHtml } from "./calendar-legacy-print";

function shift(overrides: Partial<Schedule>): Schedule {
  return {
    id: "one", date: "2026-09-02", clientId: "client", clientName: "대상자",
    service: "활동지원", workerId: "worker", workerName: "김지원",
    startTime: "08:00", endTime: "12:00", hours: 4, bonusHours: 1,
    note: "", createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
    ...overrides,
  };
}

describe("buildLegacyPrintHtml", () => {
  it("prints a weekly worker grid with time, worked hours, bonus and holiday markers", () => {
    const html = buildLegacyPrintHtml([
      shift({}),
      shift({ id: "two", startTime: "13:00", endTime: "16:00", hours: 3, bonusHours: 0.5 }),
      shift({ id: "outside", date: "2026-10-02", workerName: "다른달" }),
    ], 2026, 9, "대상자", new Set(["2026-09-02"]), [{ date: "2026-09-02", name: "임시공휴일" }]);
    expect(html).toContain("2026년 9월 근무표 (대상자)");
    expect(html).toContain("08:00–12:00<br>13:00–16:00");
    expect(html).toMatch(/<td class="hours">7<\/td><td class="bonus">1.5<\/td>/);
    expect(html).toContain("임시공휴일");
    expect(html).not.toContain("다른달");
  });

  it("marks 2인 동시 지원 next to the time so the printed sheet shows the exception", () => {
    const html = buildLegacyPrintHtml([shift({ pairSupport: true })], 2026, 9, "대상자", new Set());
    expect(html).toContain("08:00–12:00(2인)");
  });

  it("escapes names and labels before inserting them in the print window", () => {
    const html = buildLegacyPrintHtml([shift({ workerName: '<script>alert(1)</script>' })], 2026, 9, '<b>이름</b>', new Set());
    expect(html).toContain("&lt;b&gt;이름&lt;/b&gt;");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>alert(1)</script>");
  });

  it("keeps each worker's services on separate rows with the familiar abbreviations", () => {
    const html = buildLegacyPrintHtml([
      shift({ id: "ltc", service: "방문요양", hours: 4, bonusHours: 0 }),
      shift({ id: "activity", service: "활동지원", hours: 3, bonusHours: 1 }),
      shift({ id: "coach", service: "돌봄코치", hours: 2, bonusHours: 0 }),
    ], 2026, 9, "대상자", new Set());
    expect(html).toContain("김지원(요)");
    expect(html).toContain("김지원(활)");
    expect(html).toContain("김지원(코)");
    expect(html).not.toMatch(/<td class="hours">9<\/td>/);
  });

  it("separates multiple clients into named sheets instead of merging a worker's hours", () => {
    const html = buildLegacyPrintHtml([
      shift({ clientId: "first", clientName: "가 대상자", hours: 4 }),
      shift({ id: "second", clientId: "second", clientName: "나 대상자", hours: 3 }),
    ], 2026, 9, undefined, new Set());
    const sections = html.match(/<section class="page[^]*?<\/section>/g) ?? [];
    expect(sections).toHaveLength(2);
    expect(sections[0]).toContain("근무표 (가 대상자)");
    expect(sections[0]).toContain('<td class="hours">4</td>');
    expect(sections[0]).not.toContain('<td class="hours">3</td>');
    expect(sections[1]).toContain("근무표 (나 대상자)");
    expect(sections[1]).toContain('<td class="hours">3</td>');
  });
});
