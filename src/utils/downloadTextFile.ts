// src/utils/downloadTextFile.ts
// 문자열을 파일로 내려받는다(CSV 템플릿·오류 목록·명세서·근무표 내보내기).
// 10곳이 Blob → 임시 주소 → <a download> 클릭을 각자 복사해 두었고, 두 곳은 임시 주소를 돌려주지 않았다(A6-074).
// 내용은 부르는 쪽이 그대로 준다 — 엑셀 한글을 위한 BOM은 생성 함수나 부르는 쪽이 붙인다.

/** CSV 기본 MIME. */
const CSV_MIME = "text/csv;charset=utf-8;";

export function downloadTextFile(content: string, fileName: string, mimeType: string = CSV_MIME): void {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}
