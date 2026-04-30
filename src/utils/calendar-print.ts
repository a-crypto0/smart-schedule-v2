// src/utils/calendar-print.ts
import jsPDF from "jspdf";
import html2canvas from "html2canvas";
import type { Schedule, Todo, HouseCoachShift, Client } from "@/types";
import { startOfMonth, endOfMonth, startOfWeek, addDays, format, isSameMonth } from "date-fns";
import { SERVICE_COLORS } from "@/constants";

/**
 * 화면에 렌더링된 달력 DOM 요소를 캡처해 PDF로 저장.
 * 한글 폰트 문제를 우회하기 위해 html2canvas를 사용한다.
 */
export async function generateCalendarPDFFromElement(
  elementId: string,
  year: number,
  month: number,
): Promise<void> {
  const element = document.getElementById(elementId);
  if (!element) throw new Error("달력 영역을 찾을 수 없습니다.");

  // element(#calendar-printable) 자체가 스크롤 컨테이너.
  // html2canvas는 visible 영역만 캡처하므로, 부모 체인 전체를 확장해야 전체 내용 캡처 가능.
  type Saved = { el: HTMLElement; overflow: string; height: string; maxHeight: string; flex: string };
  const saved: Saved[] = [];

  const expandEl = (el: HTMLElement | null) => {
    if (!el) return;
    saved.push({ el, overflow: el.style.overflow, height: el.style.height, maxHeight: el.style.maxHeight, flex: el.style.flex });
    el.style.overflow = "visible";
    el.style.height = "auto";
    el.style.maxHeight = "none";
    el.style.flex = "none";
  };

  expandEl(element);
  expandEl(element.closest(".calendar-root") as HTMLElement | null);
  expandEl(document.querySelector("main"));

  // 스크롤을 최상단으로 초기화
  element.scrollTop = 0;

  // [data-pdf-show] 요소 임시 표시 (화면에서 hidden이지만 PDF엔 필요한 제목 등)
  type SavedDisplay = { el: HTMLElement; display: string };
  const savedDisplay: SavedDisplay[] = [];
  element.querySelectorAll<HTMLElement>("[data-pdf-show]").forEach(el => {
    savedDisplay.push({ el, display: el.style.display });
    el.style.display = "block";
  });

  // 요일 헤더 sticky 해제 (overflow:visible 환경에서 sticky가 잘못 위치할 수 있음)
  const headerRow = element.querySelector<HTMLElement>(".calendar-header-row");
  const headerRowPos = headerRow?.style.position ?? "";
  if (headerRow) headerRow.style.position = "static";

  // DOM 재렌더링 완료 대기 (2 프레임)
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

  try {
    const canvas = await html2canvas(element, {
      scale: 2,
      useCORS: true,
      allowTaint: true,
      backgroundColor: "#ffffff",
      scrollX: 0,
      scrollY: 0,
      // 전체 스크롤 높이를 캡처 대상으로 지정
      windowWidth: element.scrollWidth,
      windowHeight: element.scrollHeight,
      height: element.scrollHeight,
      width: element.scrollWidth,
    });

    const imgData = canvas.toDataURL("image/jpeg", 0.92);
    const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const pdfW = pdf.internal.pageSize.getWidth();   // 297mm
    const pdfH = pdf.internal.pageSize.getHeight();  // 210mm
    const imgH = (canvas.height / canvas.width) * pdfW;

    if (imgH <= pdfH) {
      pdf.addImage(imgData, "JPEG", 0, 0, pdfW, imgH);
    } else {
      // A4 페이지 단위로 분할
      const pagePixels = (pdfH / pdfW) * canvas.width;
      let srcY = 0;
      let page = 0;
      while (srcY < canvas.height) {
        if (page > 0) pdf.addPage();
        const sliceH = Math.min(pagePixels, canvas.height - srcY);
        const slice = document.createElement("canvas");
        slice.width = canvas.width;
        slice.height = Math.ceil(pagePixels);
        const ctx = slice.getContext("2d")!;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, slice.width, slice.height);
        ctx.drawImage(canvas, 0, srcY, canvas.width, sliceH, 0, 0, canvas.width, sliceH);
        pdf.addImage(slice.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, pdfW, pdfH);
        srcY += pagePixels;
        page++;
      }
    }

    pdf.save(`schedule_${year}-${String(month).padStart(2, "0")}.pdf`);
  } finally {
    saved.forEach(({ el, overflow, height, maxHeight, flex }) => {
      el.style.overflow = overflow;
      el.style.height = height;
      el.style.maxHeight = maxHeight;
      el.style.flex = flex;
    });
    savedDisplay.forEach(({ el, display }) => { el.style.display = display; });
    if (headerRow) headerRow.style.position = headerRowPos;
  }
}

/**
 * 새 창에 달력 HTML을 복사해 브라우저 native print를 실행한다.
 * html2canvas의 흰색 텍스트 미렌더링 버그를 완전히 우회.
 * printWin은 반드시 호출자가 동기적으로 열어야 팝업 차단을 피할 수 있다.
 */
export async function buildAndPrintCalendar(
  printWin: Window,
  elementId: string,
  year: number,
  month: number,
): Promise<void> {
  const element = document.getElementById(elementId);
  if (!element) throw new Error("달력 영역을 찾을 수 없습니다.");

  // 스크롤 컨테이너 확장 (전체 내용 노출)
  type Saved = { el: HTMLElement; overflow: string; height: string; maxHeight: string; flex: string };
  const saved: Saved[] = [];
  const expandEl = (el: HTMLElement | null) => {
    if (!el) return;
    saved.push({ el, overflow: el.style.overflow, height: el.style.height, maxHeight: el.style.maxHeight, flex: el.style.flex });
    el.style.overflow = "visible";
    el.style.height = "auto";
    el.style.maxHeight = "none";
    el.style.flex = "none";
  };
  expandEl(element);
  expandEl(element.closest(".calendar-root") as HTMLElement | null);
  expandEl(document.querySelector("main"));
  element.scrollTop = 0;

  // data-pdf-show 요소 임시 표시 (인쇄 전용 제목 등)
  type SavedDisplay = { el: HTMLElement; display: string };
  const savedDisplay: SavedDisplay[] = [];
  element.querySelectorAll<HTMLElement>("[data-pdf-show]").forEach(el => {
    savedDisplay.push({ el, display: el.style.display });
    el.style.display = "block";
  });

  // DOM 재렌더링 완료 대기
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

  try {
    // 현재 페이지의 모든 CSS 링크 (절대 URL) + 인라인 스타일
    const cssLinks = Array.from(document.querySelectorAll<HTMLLinkElement>("link[rel='stylesheet']"))
      .map(l => `<link rel="stylesheet" href="${l.href}">`)
      .join("\n");
    const inlineStyles = Array.from(document.querySelectorAll("style"))
      .map(s => s.outerHTML)
      .join("\n");

    // ── 달력을 <table> 구조로 재구성 ──────────────────────────────────────
    // <thead>는 브라우저가 매 인쇄 페이지마다 자동 반복 → position:fixed 불필요

    // 제목 (data-pdf-show)
    const titleEl = element.querySelector<HTMLElement>("[data-pdf-show]");
    const titleHTML = titleEl
      ? `<div style="font-size:15px;font-weight:700;margin-bottom:6px;">${titleEl.innerText}</div>`
      : "";

    // 요일 헤더 셀
    const headerCells = Array.from(
      element.querySelectorAll<HTMLElement>(".calendar-header-row > *")
    );
    const theadHTML = `<thead><tr>${headerCells
      .map(
        cell =>
          `<th class="${cell.className}" style="background:white;padding:4px 2px;text-align:center;border-bottom:2px solid #e5e7eb;">${cell.innerHTML}</th>`
      )
      .join("")}</tr></thead>`;

    // 주차 행 → <tbody> <tr>
    const weekRows = Array.from(
      element.querySelectorAll<HTMLElement>(".calendar-week-row")
    );
    const tbodyHTML = `<tbody>${weekRows
      .map(row => {
        const cells = Array.from(row.querySelectorAll<HTMLElement>(":scope > *"));
        return `<tr style="break-inside:avoid;page-break-inside:avoid;">${cells
          .map(
            cell =>
              `<td style="padding:0;vertical-align:top;border:1px solid #e5e7eb;"><div class="${cell.className}" style="min-height:60px;overflow:visible;border:none;">${cell.innerHTML}</div></td>`
          )
          .join("")}</tr>`;
      })
      .join("")}</tbody>`;

    const html = `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8">
  <title>${year}년 ${month}월 근무표</title>
  ${cssLinks}
  ${inlineStyles}
  <style>
    @page { size: A4 landscape; margin: 8mm 10mm; }
    html, body { width: 277mm !important; margin: 0 !important; padding: 0 !important; }
    * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    .no-print, .schedule-hours, .schedule-warning { display: none !important; }
    table { width: 100% !important; border-collapse: collapse !important; table-layout: fixed !important; }
    thead { display: table-header-group !important; }
    thead th { background: white !important; }
    tbody tr { break-inside: avoid !important; page-break-inside: avoid !important; }
    tbody td { vertical-align: top !important; }
    .calendar-cell { min-height: 60px !important; border: none !important; overflow: visible !important; }
    .schedule-card { overflow: visible !important; }
    .truncate { overflow: hidden !important; text-overflow: ellipsis !important; white-space: nowrap !important; }
    /* 근무카드 텍스트 글자 크기 축소 (한 줄 유지) */
    .text-xs { font-size: 10px !important; line-height: 1.2 !important; }
    .text-\[10px\] { font-size: 8.5px !important; }
  </style>
</head>
<body>
  ${titleHTML}
  <table>${theadHTML}${tbodyHTML}</table>
  <script>
    window.addEventListener('load', function() {
      setTimeout(function() { window.print(); }, 600);
    });
    window.addEventListener('afterprint', function() { window.close(); });
  </script>
</body>
</html>`;

    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
  } finally {
    saved.forEach(({ el, overflow, height, maxHeight, flex }) => {
      el.style.overflow = overflow;
      el.style.height = height;
      el.style.maxHeight = maxHeight;
      el.style.flex = flex;
    });
    savedDisplay.forEach(({ el, display }) => { el.style.display = display; });
  }
}

interface PrintOptions {
  year: number;
  month: number;
  schedules: Schedule[];
  todos: Todo[];
  coachShifts?: HouseCoachShift[];
  clients: Client[];
  filteredClientIds?: string[];
}

const DAYS = ["일", "월", "화", "수", "목", "금", "토"];

const SERVICE_ABBR: Record<string, string> = {
  "활동지원": "활",
  "방문요양": "요",
  "주간활동": "주",
  "주간활동(확장형)": "주확",
  "데이케어": "데",
  "방문목욕": "목",
  "시니어": "시",
  "돌봄코치": "돌",
  "일용근로": "일",
  "자부담": "자",
};

const SERVICE_BG_COLORS: Record<string, { bg: string; text: string }> = {
  "활동지원": { bg: "#FEF3C7", text: "#000" },
  "방문요양": { bg: "#DCFCE7", text: "#000" },
  "주간활동": { bg: "#E9D5FF", text: "#000" },
  "주간활동(확장형)": { bg: "#E9D5FF", text: "#000" },
  "데이케어": { bg: "#FED7AA", text: "#000" },
  "방문목욕": { bg: "#CFFAFE", text: "#000" },
  "시니어": { bg: "#FBCFE8", text: "#000" },
  "돌봄코치": { bg: "#FED7AA", text: "#000" },
  "일용근로": { bg: "#E5E7EB", text: "#000" },
  "자부담": { bg: "#F3F4F6", text: "#000" },
};

export async function generateCalendarPDF(options: PrintOptions): Promise<void> {
  const {
    year,
    month,
    schedules,
    todos,
    coachShifts = [],
    clients,
    filteredClientIds,
  } = options;

  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });

  const pageWidth = 297;
  const pageHeight = 210;
  const margin = 10;

  // Build calendar grid
  const firstDay = new Date(year, month - 1, 1);
  const lastDay = new Date(year, month, 0);
  const startDate = startOfWeek(firstDay, { weekStartsOn: 0 });

  let y = margin + 10;

  // Title
  doc.setFontSize(14);
  doc.setFont("helvetica", "bold");
  doc.text(`${year}년 ${month}월 근무표`, margin, y);
  y += 8;

  // Calendar grid
  const cellWidth = (pageWidth - 2 * margin) / 7;
  const minCellHeight = 28;

  // Days of week header
  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  DAYS.forEach((day, i) => {
    const x = margin + i * cellWidth;
    const dayColor = day === "일" || day === "토" ? "#DC2626" : "#000";
    doc.setTextColor(dayColor === "#DC2626" ? 220 : 0, dayColor === "#DC2626" ? 38 : 0, dayColor === "#DC2626" ? 38 : 0);
    doc.text(day, x + cellWidth / 2, y, { align: "center" });
  });
  doc.setTextColor(0, 0, 0);
  y += 5;

  // Determine which dates to show
  let currentDate = startDate;
  const calendarDays: Date[] = [];
  while (currentDate <= lastDay || calendarDays.length % 7 !== 0) {
    calendarDays.push(new Date(currentDate));
    currentDate = addDays(currentDate, 1);
  }

  // Draw cells
  for (let i = 0; i < calendarDays.length; i += 7) {
    const weekDates = calendarDays.slice(i, i + 7);
    let cellHeight = minCellHeight;

    // First pass: measure required height
    const cellContents = weekDates.map((date) => {
      const dateStr = format(date, "yyyy-MM-dd");
      const daySchedules = filteredClientIds
        ? schedules.filter((s) => s.date === dateStr && filteredClientIds.includes(s.clientId))
        : schedules.filter((s) => s.date === dateStr);
      const dayTodos = filteredClientIds
        ? todos.filter((t) => t.date === dateStr && (t.clientId === null || filteredClientIds.includes(t.clientId)))
        : todos.filter((t) => t.date === dateStr);
      const dayCoaches = coachShifts.filter((c) => c.date === dateStr);
      return { daySchedules, dayTodos, dayCoaches };
    });

    // Estimate height based on content
    const maxItems = Math.max(
      ...cellContents.map((c) => c.daySchedules.length + (c.dayTodos.length > 0 ? 1 : 0) + (c.dayCoaches.length > 0 ? 1 : 0))
    );
    cellHeight = Math.max(minCellHeight, 15 + maxItems * 3.5);

    // Check if we need a new page
    if (y + cellHeight > pageHeight - margin) {
      addPageFooter(doc, year, month);
      doc.addPage();
      y = margin;

      // Redraw day headers on new page
      doc.setFontSize(10);
      doc.setFont("helvetica", "bold");
      DAYS.forEach((day, i) => {
        const x = margin + i * cellWidth;
        const dayColor = day === "일" || day === "토" ? "#DC2626" : "#000";
        doc.setTextColor(dayColor === "#DC2626" ? 220 : 0, dayColor === "#DC2626" ? 38 : 0, dayColor === "#DC2626" ? 38 : 0);
        doc.text(day, x + cellWidth / 2, y, { align: "center" });
      });
      doc.setTextColor(0, 0, 0);
      y += 5;
    }

    // Draw week row
    const rowStartY = y;
    weekDates.forEach((date, dayIndex) => {
      const x = margin + dayIndex * cellWidth;
      const dateStr = format(date, "yyyy-MM-dd");
      const isCurrentMonth = isSameMonth(date, firstDay);
      const { daySchedules, dayTodos, dayCoaches } = cellContents[dayIndex];

      // Cell background
      const dayOfWeek = date.getDay();
      const isHoliday = dayOfWeek === 0 || dayOfWeek === 6 || dateStr === format(new Date(year, month - 1, 0), "yyyy-MM-dd"); // simplified
      if (isHoliday) {
        doc.setFillColor(255, 220, 220);
      } else {
        doc.setFillColor(255, 255, 255);
      }
      doc.rect(x, rowStartY, cellWidth, cellHeight, "F");
      doc.setDrawColor(200, 200, 200);
      doc.rect(x, rowStartY, cellWidth, cellHeight);

      // Date number
      doc.setFontSize(9);
      doc.setFont("helvetica", "bold");
      const numColor = !isCurrentMonth ? 200 : isHoliday ? 220 : 0;
      doc.setTextColor(numColor, 0, 0);
      doc.text(String(date.getDate()), x + 2, rowStartY + 3);
      doc.setTextColor(0, 0, 0);

      // Content
      let contentY = rowStartY + 5;
      doc.setFontSize(7);

      // Schedules
      daySchedules.forEach((s) => {
        const abbr = SERVICE_ABBR[s.service] || s.service;
        const colors = SERVICE_BG_COLORS[s.service] || { bg: "#F3F4F6", text: "#000" };
        doc.setFillColor(parseInt(colors.bg.slice(1, 3), 16), parseInt(colors.bg.slice(3, 5), 16), parseInt(colors.bg.slice(5, 7), 16));
        doc.rect(x + 1, contentY, cellWidth - 2, 2.5, "F");
        doc.setTextColor(0, 0, 0);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6);
        const text = `[${abbr}] ${s.workerName.substring(0, 3)} ${s.startTime.substring(0, 5)}-${s.endTime.substring(0, 5)}`;
        doc.text(text, x + 1.5, contentY + 1.8, { maxWidth: cellWidth - 3 });
        contentY += 3;
      });

      // Todos
      dayTodos.forEach((t) => {
        doc.setTextColor(0, 100, 200);
        doc.setFont("helvetica", "italic");
        doc.setFontSize(6);
        const todoText = `📋 ${t.content.substring(0, 10)}`;
        doc.text(todoText, x + 1.5, contentY + 1.5, { maxWidth: cellWidth - 3 });
        contentY += 2.5;
      });

      // Coach shifts
      dayCoaches.forEach((c) => {
        doc.setTextColor(150, 0, 0);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6);
        const coachText = `🛏️ ${c.coachName} ${c.startTime}-${c.endTime}`;
        doc.text(coachText, x + 1.5, contentY + 1.5, { maxWidth: cellWidth - 3 });
        contentY += 2.5;
      });
    });

    y += cellHeight;
  }

  addPageFooter(doc, year, month);
  doc.save(`schedule_${year}-${String(month).padStart(2, "0")}.pdf`);
}

function addPageFooter(doc: jsPDF, year: number, month: number) {
  const pageHeight = 210;
  const margin = 10;
  const totalPages = doc.getNumberOfPages();
  const currentPage = totalPages;

  doc.setFontSize(8);
  doc.setTextColor(150, 150, 150);
  doc.text(`생성일: ${new Date().toISOString().split("T")[0]}`, 10, pageHeight - margin);
  doc.text(`페이지 ${currentPage}`, 287, pageHeight - margin, { align: "right" });
}
