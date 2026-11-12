// src/features/calendar/components/helpers/worker-schedule-print.ts
// 다른 팀 근무표(지원인력 1명·1달) 인쇄 — 화면의 달력과 대상자별 현황을 새 창에 그대로 옮겨
// 브라우저 인쇄를 연다. 근무표 인쇄(`calendar-print.ts`)와 같은 방식이다: 페이지 CSS를 그대로
// 가져와 한글·색이 화면과 같게 나오고, 인쇄 대화상자에서 "PDF로 저장"도 된다.
//
// printWin은 호출자가 클릭 처리 안에서 동기적으로 열어야 팝업 차단을 피한다.

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);
}

export function printWorkerSchedule(printWin: Window, elementId: string, title: string): void {
  const element = document.getElementById(elementId);
  if (!element) throw new Error("인쇄할 근무표를 찾을 수 없습니다.");

  const cssLinks = Array.from(document.querySelectorAll<HTMLLinkElement>("link[rel='stylesheet']"))
    .map((link) => `<link rel="stylesheet" href="${link.href}">`)
    .join("\n");
  const inlineStyles = Array.from(document.querySelectorAll("style"))
    .map((style) => style.outerHTML)
    .join("\n");

  const html = `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(title)}</title>
  ${cssLinks}
  ${inlineStyles}
  <style>
    @page { size: A4 portrait; margin: 8mm; }
    html, body { margin: 0 !important; padding: 0 !important; background: white !important; }
    * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    .no-print { display: none !important; }
    [data-print-only] { display: block !important; }
    .worker-print-calendar > * { min-height: 64px !important; break-inside: avoid; }
    .worker-print-calendar { font-size: 10px !important; }
    .worker-print-calendar .truncate { white-space: normal !important; }
    /* 현황은 달력 다음 쪽에서 끊기더라도 대상자 카드 하나가 갈라지지 않게 한다. */
    .worker-print-summary section { break-inside: avoid; page-break-inside: avoid; }
    .worker-print-summary .grid { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; }
  </style>
</head>
<body>
  ${element.innerHTML}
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
}
