/**
 * 새 창에 달력 HTML을 복사해 브라우저 native print를 실행한다.
 *
 * 이전의 html2canvas + jsPDF 캡처 방식은 (1) 한글 음절을 자모로 분해해 깨뜨리고
 * (2) 편집 가능한 근무 카드의 flex 레이아웃 내용을 칠하지 못하는 문제가 있었다.
 * 실제 HTML/CSS로 렌더하는 native print는 한글이 정상 출력되며, 인쇄 대화상자에서
 * "PDF로 저장"을 선택하면 올바른 PDF를 얻을 수 있다.
 *
 * printWin은 반드시 호출자가 동기적으로 열어야 팝업 차단을 피할 수 있다.
 */
export async function buildAndPrintCalendar(
  printWin: Window,
  elementId: string,
  year: number,
  month: number,
  // true면 인쇄 시 근무 카드의 이름을 숨기고 시간만 크게 표시(지원인력 1명만 고른 상태 — 그 사람의 근무표,
  // useCalendarViewModel의 printTimeOnly).
  timeOnly = false,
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

    // 인쇄 헤더 (data-pdf-show) — 제목(좌) + 지원인력 본인 현황(우). innerText로 납작하게 만들면
    // 좌우 배치가 사라지므로 innerHTML을 그대로 복제하고 글자 크기는 아래 <style> 규칙이 맡는다.
    const titleEl = element.querySelector<HTMLElement>("[data-pdf-show]");
    const titleHTML = titleEl
      ? `<div class="calendar-print-header" style="margin-bottom:6px;">${titleEl.innerHTML}</div>`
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
    /* 인쇄 헤더: 제목(좌) + 지원인력 본인 현황(우, 작게). 달력 표를 밀지 않도록 크기를 고정한다. */
    .calendar-print-header { display: block !important; }
    .calendar-print-title { font-size: 15px !important; font-weight: 700 !important; }
    .calendar-print-status { font-size: 8px !important; line-height: 1.3 !important; }
    .calendar-print-status-name { font-size: 9px !important; }
    .calendar-print-status-table { border-collapse: collapse !important; }
    .calendar-print-status-table th,
    .calendar-print-status-table td { padding: 0 2px !important; white-space: nowrap !important; }
    .calendar-print-status-table thead th { border-bottom: 1px solid #94a3b8 !important; }
    .calendar-print-status-total td { border-top: 1px solid #94a3b8 !important; }
    /* 달력 표에만 적용 — 전역 table 선택자로 두면 헤더의 현황 표까지 폭 100%/고정 레이아웃이
       걸려 깨진다(현황 표는 내용 폭 그대로 우측 상단에 작게 있어야 한다). */
    .calendar-print-table { width: 100% !important; border-collapse: collapse !important; table-layout: fixed !important; }
    .calendar-print-table thead { display: table-header-group !important; }
    .calendar-print-table thead th { background: white !important; }
    .calendar-print-table tbody tr { break-inside: avoid !important; page-break-inside: avoid !important; }
    .calendar-print-table tbody td { vertical-align: top !important; }
    .calendar-print-status-table { width: auto !important; table-layout: auto !important; }
    .calendar-cell { min-height: 60px !important; border: none !important; overflow: visible !important; }
    .schedule-card { overflow: visible !important; }
    .truncate { overflow: hidden !important; text-overflow: ellipsis !important; white-space: nowrap !important; }
    /* 근무카드 텍스트 글자 크기 축소 (한 줄 유지) */
    .text-xs { font-size: 10px !important; line-height: 1.2 !important; }
    .schedule-badge { font-size: 8.5px !important; }
    /* 요일 머리글(일~토) — 근무 카드의 이름·시간과 같은 크기(10px)·굵기(700)·먹색.
       .text-xs 축소 규칙과 같은 값이라 카드 글자와 나란히 읽힌다. */
    .calendar-weekday { font-size: 10px !important; font-weight: 700 !important; color: #0f172a !important; }
    .calendar-weekday:first-child { color: #b91c1c !important; }
    .calendar-weekday:last-child { color: #1d4ed8 !important; }
    .print-time-only .calendar-weekday { font-size: 13px !important; font-weight: 800 !important; }
    /* 인쇄: 시간을 이름 아래가 아닌 오른쪽에 한 줄로 배치(페이지 넘침 방지) + 이름·시간 굵게.
       좁은 셀 폭(~149px)에서 걸리는 @container 규칙(시간 줄바꿈)을 덮어쓴다. */
    .calendar-schedule-content {
      grid-template-columns: auto minmax(0, 1fr) auto !important;
      column-gap: 0.25rem !important;
      row-gap: 0 !important;
    }
    .calendar-schedule-names {
      grid-column: 2 !important;
      grid-row: 1 !important;
      font-weight: 700 !important;
    }
    .calendar-schedule-primary,
    .calendar-schedule-secondary { font-weight: 700 !important; }
    .calendar-schedule-time {
      grid-column: 3 !important;
      grid-row: 1 !important;
      white-space: nowrap !important;
      font-weight: 700 !important;
    }
  </style>
</head>
<body class="${timeOnly ? "print-time-only" : ""}">
  ${titleHTML}
  <table class="calendar-print-table">${theadHTML}${tbodyHTML}</table>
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
