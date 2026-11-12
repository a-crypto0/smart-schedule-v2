// src/features/calendar/components/helpers/worker-schedule-print.ts
// 다른 팀 근무표(지원인력 1명·1달) 인쇄 — A4 가로. 1쪽은 달력, 다음 쪽부터 대상자별 현황 표.
//
// ⚠️ 화면 DOM을 복제하지 않고 **데이터로 독립된 HTML을 만든다.** 페이지 CSS를 가져오면
// globals.css의 인쇄 규칙(`body > div { display: block !important }` — 근무표 인쇄용)이
// 달력의 7열 grid를 한 줄로 무너뜨린다(2026-11-12 첫 구현이 그랬다). 그래서 스타일은 전부
// 이 파일 안에 있고, 달력은 인쇄 분할이 안정적인 <table>로 그린다.
//
// printWin은 호출자가 클릭 처리 안에서 동기적으로 열어야 팝업 차단을 피한다.
import { getDay, getDaysInMonth } from "date-fns";
import type { WorkerAxisShift, WorkerMonthSummary } from "@/types";

export interface WorkerSchedulePrintInput {
  workerName: string;
  year: number;
  month: number;
  shifts: WorkerAxisShift[];
  /** 아직 못 받았으면 null — 달력은 기본 색으로, 현황 쪽은 빠진다. */
  summary: WorkerMonthSummary | null;
  /** 대상자 n번째 색(화면 달력과 같은 번호). */
  clientColor: (index: number) => string;
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const DEFAULT_ACCENT = "#94a3b8";

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);
}

/** 화면 현황(`summaryShared.fmt`)과 같은 시간 표기 — 정수는 그대로, 아니면 소수 1자리. */
function fmt(hours: number): string {
  return hours % 1 === 0 ? String(hours) : hours.toFixed(1);
}

function hoursText(hours: number, bonus: number): string {
  return bonus > 0 ? `${fmt(hours + bonus)}h (실근무 ${fmt(hours)} · 가산 ${fmt(bonus)})` : `${fmt(hours)}h`;
}

function won(amount: number): string {
  return `${amount.toLocaleString("ko-KR")}원`;
}

/** 근무 id → 대상자 번호·이름 */
function clientIndexByShift(summary: WorkerMonthSummary | null): Map<string, { index: number; name: string }> {
  const map = new Map<string, { index: number; name: string }>();
  summary?.clients.forEach((client, index) => {
    for (const id of client.shiftIds) map.set(id, { index, name: client.name });
  });
  return map;
}

function calendarTable(input: WorkerSchedulePrintInput): string {
  const { year, month, shifts } = input;
  const byShift = clientIndexByShift(input.summary);
  const firstWeekday = getDay(new Date(year, month - 1, 1));
  const daysInMonth = getDaysInMonth(new Date(year, month - 1, 1));
  const byDay = new Map<number, WorkerAxisShift[]>();
  for (const shift of shifts) {
    const [shiftYear, shiftMonth, shiftDay] = shift.date.split("-").map(Number);
    if (shiftYear !== year || shiftMonth !== month) continue;
    byDay.set(shiftDay, [...(byDay.get(shiftDay) ?? []), shift]);
  }

  const cells: string[] = [];
  for (let i = 0; i < firstWeekday; i++) cells.push('<td class="blank"></td>');
  for (let day = 1; day <= daysInMonth; day++) {
    const weekday = (firstWeekday + day - 1) % 7;
    const dayShifts = [...(byDay.get(day) ?? [])].sort((a, b) => a.startTime.localeCompare(b.startTime));
    const cards = dayShifts.map((shift) => {
      const client = byShift.get(shift.id);
      const accent = client ? input.clientColor(client.index) : DEFAULT_ACCENT;
      const who = client ? ` · ${escapeHtml(client.name)}` : "";
      return `<div class="shift" style="border-left-color:${accent}">`
        + `<b>${escapeHtml(shift.startTime)}~${escapeHtml(shift.endTime)}</b>`
        + `<span>${escapeHtml(shift.service)}${who}</span></div>`;
    }).join("");
    cells.push(`<td><div class="day ${weekday === 0 ? "sun" : weekday === 6 ? "sat" : ""}">${day}</div>${cards}</td>`);
  }
  while (cells.length % 7 !== 0) cells.push('<td class="blank"></td>');

  const rows: string[] = [];
  for (let i = 0; i < cells.length; i += 7) rows.push(`<tr>${cells.slice(i, i + 7).join("")}</tr>`);
  const head = WEEKDAYS.map((label, index) => `<th class="${index === 0 ? "sun" : index === 6 ? "sat" : ""}">${label}</th>`).join("");
  return `<table class="calendar"><thead><tr>${head}</tr></thead><tbody>${rows.join("")}</tbody></table>`;
}

function legend(input: WorkerSchedulePrintInput): string {
  const clients = input.summary?.clients ?? [];
  if (clients.length === 0) return "";
  return `<ul class="legend">${clients.map((client, index) =>
    `<li><i style="background:${input.clientColor(index)}"></i>${escapeHtml(client.name)}</li>`).join("")}</ul>`;
}

function summaryTable(summary: WorkerMonthSummary): string {
  if (summary.clients.length === 0) return "";
  const hasAmount = summary.totalAmount !== undefined;
  const rows = summary.clients.flatMap((client) => client.services.map((row, rowIndex) => `<tr>`
    + (rowIndex === 0
      ? `<td rowspan="${client.services.length}" class="client">${escapeHtml(client.name)}<div class="sub">${hoursText(client.hours, client.bonus)} · ${client.count}건</div></td>`
      : "")
    + `<td>${escapeHtml(row.service)}</td>`
    + `<td class="num">${hoursText(row.hours, row.bonus)}</td>`
    + `<td class="num">${row.count}건</td>`
    + (hasAmount ? `<td class="num">${row.amount !== undefined ? won(row.amount) : ""}</td>` : "")
    + `</tr>`));
  const total = `<tr class="total"><td colspan="2">합계</td>`
    + `<td class="num">${hoursText(summary.totalHours, summary.totalBonus)}</td>`
    + `<td class="num">${summary.totalCount}건</td>`
    + (hasAmount ? `<td class="num">${won(summary.totalAmount ?? 0)}</td>` : "")
    + `</tr>`;
  const warn = summary.missingUnitPrice
    ? '<p class="note warn">장기요양 단가가 등록되지 않은 근무가 있어 일부 금액이 0원으로 잡혔습니다.</p>'
    : "";
  return `<section class="summary">`
    + `<h2>대상자별 현황</h2>`
    + `<table class="summary-table"><thead><tr><th>대상자</th><th>서비스</th><th>시간</th><th>건수</th>${hasAmount ? "<th>장기요양 금액</th>" : ""}</tr></thead>`
    + `<tbody>${rows.join("")}${total}</tbody></table>`
    + `<p class="note">근무 시작일 기준으로 집계합니다. 시간은 실근무와 가산을 합한 값입니다.</p>${warn}`
    + `</section>`;
}

/** 인쇄 창에 쓸 HTML 전체(순수 함수 — 테스트가 직접 본다). */
export function buildWorkerSchedulePrintHtml(input: WorkerSchedulePrintInput): string {
  const title = `${input.workerName} ${input.year}년 ${input.month}월 근무표`;
  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<title>${escapeHtml(title)}</title>
<style>
  @page { size: A4 landscape; margin: 8mm 10mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body { margin: 0; padding: 0; background: #fff; color: #0f172a;
    font-family: "Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif; font-size: 10px; }
  body { width: 277mm; }
  header { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin-bottom: 4px; }
  h1 { font-size: 15px; margin: 0; }
  header .meta { font-size: 9px; color: #475569; }
  .legend { list-style: none; display: flex; flex-wrap: wrap; gap: 2px 10px; margin: 0 0 4px; padding: 0; font-size: 9px; }
  .legend li { display: flex; align-items: center; gap: 3px; }
  .legend i { display: inline-block; width: 8px; height: 8px; border-radius: 50%; }
  table.calendar { width: 100%; border-collapse: collapse; table-layout: fixed; }
  table.calendar thead { display: table-header-group; }
  table.calendar th { border: 1px solid #cbd5e1; background: #f1f5f9; padding: 3px 0; font-size: 10px; font-weight: 700; }
  table.calendar td { border: 1px solid #cbd5e1; vertical-align: top; padding: 2px 3px 3px; height: 26mm; overflow: hidden; }
  table.calendar tr { break-inside: avoid; page-break-inside: avoid; }
  td.blank { background: #f8fafc; }
  .day { font-weight: 700; font-size: 10px; margin-bottom: 1px; }
  .sun { color: #b91c1c; }
  .sat { color: #1d4ed8; }
  .shift { border: 1px solid #e2e8f0; border-left-width: 3px; border-radius: 2px; padding: 0 3px; margin-top: 1px;
    font-size: 8.5px; line-height: 1.25; background: #f8fafc; }
  /* 두 줄: 시간 / 서비스 · 대상자. 칸이 좁으면 둘째 줄만 말줄임한다. */
  .shift b, .shift span { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .shift b { font-weight: 700; }
  .summary { break-before: page; page-break-before: always; }
  .summary h2 { font-size: 13px; margin: 0 0 6px; }
  table.summary-table { border-collapse: collapse; width: 100%; font-size: 10px; }
  table.summary-table th, table.summary-table td { border: 1px solid #cbd5e1; padding: 3px 6px; text-align: left; vertical-align: top; }
  table.summary-table th { background: #f1f5f9; }
  table.summary-table tr { break-inside: avoid; page-break-inside: avoid; }
  td.client { font-weight: 700; }
  td.client .sub { font-weight: 400; color: #475569; font-size: 9px; }
  table.summary-table td.num { text-align: right; white-space: nowrap; }
  tr.total td { font-weight: 700; background: #f8fafc; }
  .note { font-size: 9px; color: #475569; margin: 4px 0 0; }
  .note.warn { color: #b45309; }
</style>
</head>
<body>
<header>
  <h1>${escapeHtml(title)}</h1>
  ${input.summary ? `<span class="meta">총 ${hoursText(input.summary.totalHours, input.summary.totalBonus)} · ${input.summary.totalCount}건</span>` : ""}
</header>
${legend(input)}
${calendarTable(input)}
${input.summary ? summaryTable(input.summary) : ""}
<script>
  window.addEventListener('load', function () { setTimeout(function () { window.print(); }, 300); });
  window.addEventListener('afterprint', function () { window.close(); });
</script>
</body>
</html>`;
}

export function printWorkerSchedule(printWin: Window, input: WorkerSchedulePrintInput): void {
  printWin.document.open();
  printWin.document.write(buildWorkerSchedulePrintHtml(input));
  printWin.document.close();
}
