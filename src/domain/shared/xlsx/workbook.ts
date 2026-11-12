// src/domain/shared/xlsx/workbook.ts
// 최소 xlsx 쓰기 — 글자·숫자·수식(+계산값)·서식·병합·열 너비·틀 고정·인쇄 설정.
//
// 양식(근무표 등)을 엑셀 그대로 내보내기 위한 것이라 읽기는 없다. 수식 칸에는 앱이 계산한
// 값을 함께 넣고(미리보기·모바일 뷰어는 수식을 계산하지 않는다) 통합 문서에
// `fullCalcOnLoad`를 켜 엑셀이 열 때 다시 계산하게 한다 — 사용자가 칸을 고치면 수식이 따라온다.
import { buildZip } from "@/domain/shared/xlsx/zip";

export interface CellStyle {
  bold?: boolean;
  fontSize?: number;
  /** 글자색 RRGGBB */
  color?: string;
  /** 배경색 RRGGBB */
  fill?: string;
  border?: boolean;
  align?: "left" | "center" | "right";
  vAlign?: "top" | "center";
  wrap?: boolean;
  /** 표시 형식(예: `#,##0`) */
  numFmt?: string;
}

export type CellValue = string | number | null;

export interface Cell {
  value?: CellValue;
  /** `=` 없이 쓴다. value가 있으면 계산값으로 함께 저장한다. */
  formula?: string;
  style?: CellStyle;
}

export interface SheetSpec {
  name: string;
  /** "A1" → 칸 */
  cells: Map<string, Cell>;
  merges: string[];
  /** 1부터 세는 열 번호 → 너비(문자 수) */
  colWidths: Map<number, number>;
  rowHeights: Map<number, number>;
  /** 이 행·열 앞까지 고정(예: {row: 7, col: 3} = 1~6행·A~B열 고정) */
  freeze?: { row: number; col: number };
  landscape?: boolean;
  /** 인쇄 시 가로 한 장에 맞춘다 */
  fitToWidth?: boolean;
  /** 인쇄 영역(예: `A1:AG30`) — 없으면 시트 전체 */
  printArea?: string;
}

export function columnLetter(col: number): string {
  let n = col;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function cellRef(row: number, col: number): string {
  return `${columnLetter(col)}${row}`;
}

/** 시트 하나를 채우는 도우미 — 행·열은 1부터 센다. */
export class SheetBuilder {
  readonly spec: SheetSpec;

  constructor(name: string) {
    this.spec = { name, cells: new Map(), merges: [], colWidths: new Map(), rowHeights: new Map() };
  }

  set(row: number, col: number, cell: Cell): this {
    this.spec.cells.set(cellRef(row, col), cell);
    return this;
  }

  /** 병합 — 값과 서식은 왼쪽 위 칸에 두고, 테두리가 이어지도록 나머지 칸에도 서식만 깐다. */
  merge(row1: number, col1: number, row2: number, col2: number, cell: Cell): this {
    for (let r = row1; r <= row2; r += 1) {
      for (let c = col1; c <= col2; c += 1) this.set(r, c, r === row1 && c === col1 ? cell : { style: cell.style });
    }
    this.spec.merges.push(`${cellRef(row1, col1)}:${cellRef(row2, col2)}`);
    return this;
  }

  width(col: number, chars: number): this {
    this.spec.colWidths.set(col, chars);
    return this;
  }

  height(row: number, points: number): this {
    this.spec.rowHeights.set(row, points);
    return this;
  }
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    // XML 1.0에서 허용되지 않는 제어 문자는 버린다(엑셀이 파일을 "손상됨"으로 연다).
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
}

// ── 서식 표 ───────────────────────────────────────────────────────────────

const FONT_NAME = "맑은 고딕";
const DEFAULT_FONT_SIZE = 10;

class StyleTable {
  private fonts = [`<font><sz val="${DEFAULT_FONT_SIZE}"/><name val="${FONT_NAME}"/><family val="3"/><charset val="129"/></font>`];
  private fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  private borders = ["<border><left/><right/><top/><bottom/><diagonal/></border>"];
  private numFmts: string[] = [];
  private xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  private xfIndex = new Map<string, number>();

  private indexOf(list: string[], xml: string): number {
    const found = list.indexOf(xml);
    if (found >= 0) return found;
    list.push(xml);
    return list.length - 1;
  }

  id(style: CellStyle | undefined): number {
    if (!style) return 0;
    const key = JSON.stringify(style);
    const cached = this.xfIndex.get(key);
    if (cached !== undefined) return cached;

    const fontId = this.indexOf(this.fonts, `<font>${style.bold ? "<b/>" : ""}<sz val="${style.fontSize ?? DEFAULT_FONT_SIZE}"/>${
      style.color ? `<color rgb="FF${style.color}"/>` : ""
    }<name val="${FONT_NAME}"/><family val="3"/><charset val="129"/></font>`);
    const fillId = style.fill
      ? this.indexOf(this.fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${style.fill}"/><bgColor indexed="64"/></patternFill></fill>`)
      : 0;
    const borderId = style.border
      ? this.indexOf(this.borders, '<border><left style="thin"><color indexed="64"/></left><right style="thin"><color indexed="64"/></right><top style="thin"><color indexed="64"/></top><bottom style="thin"><color indexed="64"/></bottom><diagonal/></border>')
      : 0;
    const numFmtId = style.numFmt ? 164 + this.indexOf(this.numFmts, style.numFmt) : 0;
    const align = style.align || style.vAlign || style.wrap
      ? `<alignment${style.align ? ` horizontal="${style.align}"` : ""} vertical="${style.vAlign ?? "center"}"${style.wrap ? ' wrapText="1"' : ""}/>`
      : "";
    const xf = `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"${
      numFmtId ? ' applyNumberFormat="1"' : ""}${fontId ? ' applyFont="1"' : ""}${fillId ? ' applyFill="1"' : ""}${
      borderId ? ' applyBorder="1"' : ""}${align ? ' applyAlignment="1">' + align + "</xf>" : "/>"}`;
    this.xfs.push(xf);
    const id = this.xfs.length - 1;
    this.xfIndex.set(key, id);
    return id;
  }

  xml(): string {
    const numFmts = this.numFmts.length
      ? `<numFmts count="${this.numFmts.length}">${this.numFmts
        .map((code, i) => `<numFmt numFmtId="${164 + i}" formatCode="${escapeXml(code)}"/>`).join("")}</numFmts>`
      : "";
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${numFmts}<fonts count="${this.fonts.length}">${this.fonts.join("")}</fonts><fills count="${this.fills.length}">${this.fills.join("")}</fills><borders count="${this.borders.length}">${this.borders.join("")}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${this.xfs.length}">${this.xfs.join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }
}

// ── 시트 XML ──────────────────────────────────────────────────────────────

function parseRef(ref: string): { row: number; col: number } {
  const match = /^([A-Z]+)(\d+)$/.exec(ref);
  if (!match) throw new Error(`잘못된 칸 주소: ${ref}`);
  const col = match[1].split("").reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0);
  return { row: Number(match[2]), col };
}

function cellXml(ref: string, cell: Cell, styles: StyleTable): string {
  const s = styles.id(cell.style);
  const sAttr = s ? ` s="${s}"` : "";
  const value = cell.value;
  if (cell.formula) {
    const f = `<f>${escapeXml(cell.formula)}</f>`;
    if (typeof value === "number" && Number.isFinite(value)) return `<c r="${ref}"${sAttr}>${f}<v>${value}</v></c>`;
    if (typeof value === "string") return `<c r="${ref}"${sAttr} t="str">${f}<v>${escapeXml(value)}</v></c>`;
    return `<c r="${ref}"${sAttr}>${f}</c>`;
  }
  if (typeof value === "number" && Number.isFinite(value)) return `<c r="${ref}"${sAttr}><v>${value}</v></c>`;
  if (typeof value === "string" && value !== "") {
    return `<c r="${ref}"${sAttr} t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
  }
  return `<c r="${ref}"${sAttr}/>`;
}

function sheetXml(sheet: SheetSpec, styles: StyleTable): string {
  const rows = new Map<number, { col: number; xml: string }[]>();
  let maxRow = 1;
  let maxCol = 1;
  for (const [ref, cell] of sheet.cells) {
    const { row, col } = parseRef(ref);
    maxRow = Math.max(maxRow, row);
    maxCol = Math.max(maxCol, col);
    const list = rows.get(row) ?? [];
    list.push({ col, xml: cellXml(ref, cell, styles) });
    rows.set(row, list);
  }
  for (const row of sheet.rowHeights.keys()) if (!rows.has(row)) rows.set(row, []);

  const rowXml = [...rows.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([row, cells]) => {
      const height = sheet.rowHeights.get(row);
      const hAttr = height ? ` ht="${height}" customHeight="1"` : "";
      return `<row r="${row}"${hAttr}>${cells.sort((a, b) => a.col - b.col).map((c) => c.xml).join("")}</row>`;
    })
    .join("");

  const cols = [...sheet.colWidths.entries()].sort((a, b) => a[0] - b[0])
    .map(([col, width]) => `<col min="${col}" max="${col}" width="${width}" customWidth="1"/>`).join("");

  const freeze = sheet.freeze
    ? (() => {
      const { row, col } = sheet.freeze;
      const xSplit = col - 1;
      const ySplit = row - 1;
      const pane = xSplit && ySplit ? "bottomRight" : xSplit ? "topRight" : "bottomLeft";
      return `<pane${xSplit ? ` xSplit="${xSplit}"` : ""}${ySplit ? ` ySplit="${ySplit}"` : ""} topLeftCell="${cellRef(row, col)}" activePane="${pane}" state="frozen"/><selection pane="${pane}"/>`;
    })()
    : "";

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${
  sheet.fitToWidth ? '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' : ""
}<dimension ref="A1:${cellRef(maxRow, maxCol)}"/><sheetViews><sheetView workbookViewId="0">${freeze}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="16.5"/>${
  cols ? `<cols>${cols}</cols>` : ""
}<sheetData>${rowXml}</sheetData>${
  sheet.merges.length ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>` : ""
}<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9"${
  sheet.landscape ? ' orientation="landscape"' : ""
}${sheet.fitToWidth ? ' fitToWidth="1" fitToHeight="0"' : ""}/></worksheet>`;
}

/** 엑셀 시트 이름 규칙 — 31자, `[]:*?/\` 금지. */
export function safeSheetName(name: string): string {
  const cleaned = name.replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31);
  return cleaned || "Sheet";
}

function definedNames(sheets: SheetSpec[]): string {
  const names = sheets.flatMap((sheet, i) => {
    if (!sheet.printArea) return [];
    const absolute = sheet.printArea.replace(/([A-Z]+)(\d+)/g, "$$$1$$$2");
    const quoted = `'${safeSheetName(sheet.name).replace(/'/g, "''")}'`;
    return [`<definedName name="_xlnm.Print_Area" localSheetId="${i}">${escapeXml(`${quoted}!${absolute}`)}</definedName>`];
  });
  return names.length ? `<definedNames>${names.join("")}</definedNames>` : "";
}

/** 시트들을 xlsx 바이트로 만든다. */
export function buildXlsx(sheets: SheetSpec[]): Uint8Array {
  if (sheets.length === 0) throw new Error("시트가 없습니다.");
  const encoder = new TextEncoder();
  const styles = new StyleTable();
  const sheetFiles = sheets.map((sheet, i) => ({
    path: `xl/worksheets/sheet${i + 1}.xml`,
    data: encoder.encode(sheetXml(sheet, styles)),
  }));

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${
  sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")
}</Types>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets>${
  sheets.map((sheet, i) => `<sheet name="${escapeXml(safeSheetName(sheet.name))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")
}</sheets>${definedNames(sheets)}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`;
  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${
  sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")
}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;

  return buildZip([
    { path: "[Content_Types].xml", data: encoder.encode(contentTypes) },
    { path: "_rels/.rels", data: encoder.encode(rootRels) },
    { path: "xl/workbook.xml", data: encoder.encode(workbook) },
    { path: "xl/_rels/workbook.xml.rels", data: encoder.encode(workbookRels) },
    // 시트 XML을 먼저 만들어야 서식 표가 채워진다.
    ...sheetFiles,
    { path: "xl/styles.xml", data: encoder.encode(styles.xml()) },
  ]);
}
