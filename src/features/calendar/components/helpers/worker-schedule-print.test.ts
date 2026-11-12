import { describe, expect, it } from "vitest";
import { buildWorkerSchedulePrintHtml } from "./worker-schedule-print";
import type { WorkerMonthSummary } from "@/types";

const summary: WorkerMonthSummary = {
  clients: [
    { key: "c0", name: "박순복", visible: true, hours: 7, bonus: 1, count: 2, services: [{ service: "활동지원", hours: 7, bonus: 1, count: 2 }], shiftIds: ["s1", "s3"] },
    { key: "c1", name: "다른 팀 대상자 A", visible: false, hours: 4, bonus: 0, count: 1, amount: 120000, services: [{ service: "방문요양", hours: 4, bonus: 0, count: 1, amount: 120000 }], shiftIds: ["s2"] },
  ],
  totalHours: 11, totalBonus: 1, totalCount: 3, totalAmount: 120000, missingUnitPrice: false,
};
const shifts = [
  { id: "s2", date: "2026-11-02", workerId: "w", service: "방문요양", startTime: "15:00", endTime: "19:00", hours: 4 },
  { id: "s1", date: "2026-11-02", workerId: "w", service: "활동지원", startTime: "08:00", endTime: "15:00", hours: 7 },
  { id: "s3", date: "2026-12-01", workerId: "w", service: "활동지원", startTime: "08:00", endTime: "09:00", hours: 1 },
];
const colors = ["#111111", "#222222"];
const build = (overrides = {}) => buildWorkerSchedulePrintHtml({
  workerName: "김<가>순", year: 2026, month: 11, shifts, summary, clientColor: (i) => colors[i], ...overrides,
});

describe("다른 팀 근무표 인쇄 HTML", () => {
  it("A4 가로 · 페이지 CSS 없이 독립된 표 달력이다", () => {
    const html = build();
    expect(html).toContain("size: A4 landscape");
    expect(html).not.toContain('rel="stylesheet"');
    expect(html).toContain('<table class="calendar">');
    // 2026-11-01은 일요일 — 빈 칸 없이 시작하고 5주(35칸)로 맞춘다.
    const body = html.slice(html.indexOf("<tbody>"), html.indexOf("</tbody>"));
    expect(body.match(/<tr>/g)).toHaveLength(5);
    expect(body.match(/<td/g)).toHaveLength(35);
  });

  it("이름은 이스케이프하고, 근무는 시작 시각순·대상자 색과 이름을 싣고, 다른 달 근무는 뺀다", () => {
    const html = build();
    expect(html).toContain("김&lt;가&gt;순 2026년 11월 근무표");
    expect(html).not.toContain("김<가>순");
    const first = html.indexOf("08:00~15:00");
    const second = html.indexOf("15:00~19:00");
    expect(first).toBeGreaterThan(0);
    expect(second).toBeGreaterThan(first);
    expect(html).toContain('border-left-color:#111111"><b>08:00~15:00</b><span>활동지원 · 박순복</span>');
    expect(html).toContain("방문요양 · 다른 팀 대상자 A");
    expect(html).not.toContain("08:00~09:00");
  });

  it("대상자별 현황은 다음 쪽 표로 — 합계·금액 열 포함", () => {
    const html = build();
    expect(html).toContain("page-break-before: always");
    expect(html).toContain("<h2>대상자별 현황</h2>");
    expect(html).toContain("<th>장기요양 금액</th>");
    expect(html).toContain("120,000원");
    expect(html).toContain("8h (실근무 7 · 가산 1)");
    expect(html).toMatch(/<tr class="total"><td colspan="2">합계<\/td>/);
  });

  it("현황을 아직 못 받았으면 달력만, 기본 색으로", () => {
    const html = build({ summary: null });
    expect(html).not.toContain("<h2>대상자별 현황</h2>");
    expect(html).toContain("border-left-color:#94a3b8");
  });
});
