// src/features/calendar/components/helpers/calendar-legacy-print.ts
import type { Holiday, Schedule } from "@/types";
import { daysInMonth } from "@/domain/shared/dateHelpers";
import { round1 } from "@/domain/shared/rounding";
import { WEEKDAY_LABELS } from "@/constants";
import { serviceDisplay } from "@/domain/service/serviceRegistry";


function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char] ?? char);
}

function displayHours(value: number): string {
  return String(round1(value));
}

/** The old paper roster repeats workers beneath each seven-day week. No extra data is fetched. */
export function buildLegacyPrintHtml(
  schedules: Schedule[],
  year: number,
  month: number,
  titleName: string | undefined,
  holidaySet: Set<string>,
  holidays: Holiday[] = [],
): string {
  const monthPrefix = `${year}-${String(month).padStart(2, "0")}-`;
  const monthSchedules = schedules.filter((schedule) => schedule.date.startsWith(monthPrefix) && !schedule.isPublicHolidaySession);
  const clientGroups = new Map<string, { name: string; schedules: Schedule[] }>();
  for (const schedule of monthSchedules) {
    const group = clientGroups.get(schedule.clientId) ?? { name: schedule.clientName || "대상자", schedules: [] };
    group.schedules.push(schedule);
    clientGroups.set(schedule.clientId, group);
  }
  if (clientGroups.size === 0) clientGroups.set("", { name: titleName || "대상자", schedules: [] });
  const firstDay = new Date(year, month - 1, 1).getDay();
  const lastDay = daysInMonth(year, month);
  const weekCount = Math.ceil((firstDay + lastDay) / 7);
  const holidayNames = new Map(holidays.map((holiday) => [holiday.date, holiday.name]));
  const baseTitle = `${year}년 ${month}월 근무표`;
  // 20 + 7 × (22 + 7 + 7) = 272mm, within A4 landscape's 283mm printable width.
  const columns = `<col style="width:20mm">${WEEKDAY_LABELS.map(() => '<col style="width:22mm"><col style="width:7mm"><col style="width:7mm">').join("")}`;
  // A sheet always belongs to one client. Combining clients into a worker row hides whose shift it is.
  // Five worker/service rows per sheet keeps the familiar height legible on A4 landscape.
  const pageSpecs = [...clientGroups].sort((a, b) => a[1].name.localeCompare(b[1].name, "ko")).flatMap(([, group]) => {
    const workers = new Map<string, { name: string; service: string }>();
    const shifts = new Map<string, Schedule[]>();
    for (const schedule of group.schedules) {
      const rowKey = `${schedule.workerId}|${schedule.service}`;
      workers.set(rowKey, { name: schedule.workerName || "미배정", service: schedule.service });
      const key = `${rowKey}|${schedule.date}`;
      shifts.set(key, [...(shifts.get(key) ?? []), schedule]);
    }
    const workerRows = [...workers].sort((a, b) =>
      a[1].name.localeCompare(b[1].name, "ko") || a[1].service.localeCompare(b[1].service, "ko"));
    const pages: Array<Array<[string, { name: string; service: string }]>> = [];
    for (let start = 0; start < workerRows.length; start += 5) pages.push(workerRows.slice(start, start + 5));
    if (pages.length === 0) pages.push([]);
    const title = `${baseTitle} (${clientGroups.size > 1 ? group.name : titleName || group.name})`;
    return pages.map((pageWorkers) => ({ pageWorkers, shifts, title }));
  });

  const pages = pageSpecs.map(({ pageWorkers, shifts, title }, pageIndex) => {
    const weeks = Array.from({ length: weekCount }, (_, weekIndex) => {
      const dates = WEEKDAY_LABELS.map((_, dayIndex) => {
        const day = weekIndex * 7 + dayIndex - firstDay + 1;
        return day >= 1 && day <= lastDay ? day : null;
      });
      const dateCells = dates.map((day, dayIndex) => {
        const date = day === null ? "" : `${monthPrefix}${String(day).padStart(2, "0")}`;
        const holiday = !!date && holidaySet.has(date);
        const dayClass = holiday || dayIndex === 0 ? "sun" : dayIndex === 6 ? "sat" : "";
        return `<th class="date ${dayClass}" colspan="3">${day ?? ""}${holiday ? `<span class="holiday">${escapeHtml(holidayNames.get(date) || "공휴일")}</span>` : ""}</th>`;
      }).join("");
      const rows = pageWorkers.map(([rowKey, worker]) => {
        const cells = dates.map((day) => {
          const date = day === null ? "" : `${monthPrefix}${String(day).padStart(2, "0")}`;
          const entries = date ? (shifts.get(`${rowKey}|${date}`) ?? []) : [];
          const times = entries
            .sort((a, b) => a.startTime.localeCompare(b.startTime))
            .map((shift) => `${escapeHtml(shift.startTime)}–${escapeHtml(shift.endTime)}${shift.isOvernightEnd ? "(+1)" : ""}${shift.pairSupport ? "(2인)" : ""}`)
            .join("<br>");
          const hours = entries.reduce((sum, shift) => sum + (shift.hours || 0), 0);
          const bonus = entries.reduce((sum, shift) => sum + (shift.bonusHours || 0), 0);
          return `<td class="time">${times}</td><td class="hours">${entries.length ? displayHours(hours) : ""}</td><td class="bonus">${bonus ? displayHours(bonus) : ""}</td>`;
        }).join("");
        const serviceLabel = serviceDisplay(worker.service).abbr;
        return `<tr><th class="worker">${escapeHtml(worker.name)}(${escapeHtml(serviceLabel)})</th>${cells}</tr>`;
      }).join("");
      return `<tr class="dates"><th class="worker-heading">근무자</th>${dateCells}</tr><tr class="subhead"><th></th>${dates.map(() => "<th>시간</th><th>근무</th><th>추가</th>").join("")}</tr>${rows}`;
    }).join("");
    return `<section class="page${weekCount === 6 ? " dense" : ""}"><h1>${escapeHtml(title)}${pageSpecs.length > 1 ? ` <small>${pageIndex + 1}/${pageSpecs.length}</small>` : ""}</h1><table><colgroup>${columns}</colgroup><tbody>${weeks}</tbody></table></section>`;
  }).join("");

  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${escapeHtml(baseTitle)}</title><style>
    @page { size: A4 landscape; margin: 7mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { margin: 0; color: #111; font-family: Arial, "Malgun Gothic", sans-serif; }
    .page { page-break-after: always; }
    .page:last-child { page-break-after: auto; }
    .dense th, .dense td { height: 15px; font-size: 9px; }
    h1 { font-size: 14px; margin: 0 0 5px; }
    h1 small { font-size: 10px; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 10px; }
    th, td { border: 1px solid #111; height: 19px; padding: 1px 2px; text-align: center; vertical-align: middle; }
    .worker, .worker-heading { width: 20mm; font-weight: 700; white-space: nowrap; }
    .dates th { background: #dfead8; font-weight: 700; }
    .dates .sun { color: #c82020; } .dates .sat { color: #1552bd; }
    .holiday { color: #bd2020; font-size: 7px; margin-left: 3px; }
    .subhead th { background: #fff2ce; font-weight: 600; }
    td.time { white-space: nowrap; font-weight: 600; }
    td.hours, td.bonus { font-weight: 600; }
    td.bonus { color: #c82020; }
    tr { break-inside: avoid; }
    @media screen { body { padding: 12px; } .page { margin-bottom: 24px; } }
  </style></head><body>${pages}<script>
    window.addEventListener('load', function () { setTimeout(function () { window.print(); }, 300); });
    window.addEventListener('afterprint', function () { window.close(); });
  </script></body></html>`;
}

export function buildAndPrintLegacyCalendar(
  printWin: Window,
  schedules: Schedule[],
  year: number,
  month: number,
  titleName: string | undefined,
  holidaySet: Set<string>,
  holidays: Holiday[] = [],
): void {
  printWin.document.open();
  printWin.document.write(buildLegacyPrintHtml(schedules, year, month, titleName, holidaySet, holidays));
  printWin.document.close();
}
