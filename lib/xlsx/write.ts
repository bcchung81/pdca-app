// 최소 엑셀(.xlsx, SpreadsheetML) 쓰기 — 새 의존성 없이 jszip으로 압축 묶음만 만듭니다(순수 함수, 입출력 없음).
// 글은 모두 inlineStr로만 써서 「=」「+」「-」「@」로 시작해도 수식으로 실행되지 않음(수식 칸은 아예 만들지 않음).
// 지원하는 것: 시트 여러 장 · 머리 행(굵게·음영·고정·자동 필터) · 열 너비 · 숫자 칸 서식(천 단위·소수). 그 밖의 서식은 두지 않음.

import JSZip from "jszip";

/** 칸 값 — 글은 inlineStr, 숫자는 숫자 칸(유한한 수만), null·undefined·빈 글은 빈 칸 */
export type XlsxCell = string | number | null | undefined;
/** 숫자 칸 서식: 정수(1,234) · 소수 2자리(1,234.50) · 소수 4자리(0.0123) */
export type XlsxFormat = "int" | "dec2" | "dec4";

export interface XlsxSheet {
  name: string;
  header: string[];
  rows: XlsxCell[][];
  /** 열 너비(글자 수, 없으면 머리 글자 수로 어림) */
  widths?: number[];
  /** 열별 숫자 서식(숫자 칸에만 적용) */
  formats?: Array<XlsxFormat | undefined>;
}

/** 칸 하나에 담을 수 있는 글자 수(엑셀 한도 32,767) */
export const CELL_TEXT_MAX = 32_000;
/** 시트 이름 최대 글자 수(엑셀 한도) */
export const SHEET_NAME_MAX = 31;

/** 시트 이름: 금지 문자([ ] : * ? / \)·제어 문자 제거, 앞뒤 작은따옴표·공백 제거, 31자, 비면 「시트N」, 대소문자 무시 중복은 뒤에 번호 */
export function sheetNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((raw, i) => {
    let base = Array.from(raw.replace(/[\[\]:*?/\\\u0000-\u001f]/g, " ").trim().replace(/^'+|'+$/g, "").trim()).slice(0, SHEET_NAME_MAX).join("").trim();
    if (!base || base.toLowerCase() === "history") base = base ? `${base}_` : `시트${i + 1}`;
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) {
      const suffix = `_${n}`;
      name = `${Array.from(base).slice(0, SHEET_NAME_MAX - suffix.length).join("")}${suffix}`;
    }
    used.add(name.toLowerCase());
    return name;
  });
}

/** XML 1.0에서 허용되지 않는 글자(제어 문자 · 짝 없는 서로게이트 · U+FFFE·U+FFFF)를 걷고 특수문자를 이스케이프 */
export function xmlText(s: string): string {
  let out = "";
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c === 0x9 || c === 0xa) out += ch;
    else if (c === 0xd) out += "\n";
    else if (c < 0x20 || (c >= 0xd800 && c <= 0xdfff) || c === 0xfffe || c === 0xffff) continue;
    else out += ch === "&" ? "&amp;" : ch === "<" ? "&lt;" : ch === ">" ? "&gt;" : ch === '"' ? "&quot;" : ch;
  }
  return out;
}

/** 0 → A, 25 → Z, 26 → AA */
export function colName(i: number): string {
  let n = i;
  let s = "";
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

const STYLE = { text: 0, head: 1, int: 2, dec2: 3, dec4: 4 } as const;

function textCell(ref: string, s: string, style: number): string {
  const t = Array.from(s.replace(/\r\n?/g, "\n")).slice(0, CELL_TEXT_MAX).join("");
  return `<c r="${ref}" t="inlineStr"${style ? ` s="${style}"` : ""}><is><t xml:space="preserve">${xmlText(t)}</t></is></c>`;
}

function sheetXml(sheet: XlsxSheet): string {
  const cols = sheet.header.length;
  const widths = sheet.header.map((h, i) => sheet.widths?.[i] ?? Math.min(40, Math.max(10, Array.from(h).length * 2 + 2)));
  const out: string[] = [];
  out.push('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>');
  out.push('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">');
  out.push('<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/></sheetView></sheetViews>');
  out.push('<sheetFormatPr defaultRowHeight="15"/>');
  if (cols) out.push(`<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`);
  out.push("<sheetData>");
  out.push(`<row r="1">${sheet.header.map((h, i) => textCell(`${colName(i)}1`, h, STYLE.head)).join("")}</row>`);
  sheet.rows.forEach((row, r) => {
    const cells: string[] = [];
    row.slice(0, cols).forEach((v, c) => {
      const ref = `${colName(c)}${r + 2}`;
      if (typeof v === "number") {
        if (!Number.isFinite(v)) return;
        const f = sheet.formats?.[c];
        cells.push(`<c r="${ref}"${f ? ` s="${STYLE[f]}"` : ""}><v>${v}</v></c>`);
      } else if (typeof v === "string" && v !== "") cells.push(textCell(ref, v, STYLE.text));
    });
    out.push(`<row r="${r + 2}">${cells.join("")}</row>`);
  });
  out.push("</sheetData>");
  if (cols) out.push(`<autoFilter ref="A1:${colName(cols - 1)}${sheet.rows.length + 1}"/>`);
  out.push("</worksheet>");
  return out.join("");
}

const STYLES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<numFmts count="1"><numFmt numFmtId="164" formatCode="0.0000"/></numFmts>' +
  '<fonts count="2"><font><sz val="11"/><name val="Malgun Gothic"/></font><font><b/><sz val="11"/><name val="Malgun Gothic"/></font></fonts>' +
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8EEF5"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="5">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
  '<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  "</cellXfs>" +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  "</styleSheet>";

/** 시트들을 .xlsx 바이트로. 시트 이름은 sheetNames로 고쳐 쓰고, 머리가 없는 시트는 거절 */
export async function writeXlsx(sheets: XlsxSheet[]): Promise<Uint8Array> {
  if (!sheets.length) throw new Error("시트가 없습니다.");
  for (const s of sheets) if (!s.header.length) throw new Error(`머리 행이 없는 시트: ${s.name}`);
  const names = sheetNames(sheets.map((s) => s.name));
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("") +
      "</Types>",
  );
  zip.file(
    "_rels/.rels",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  );
  zip.file(
    "xl/workbook.xml",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
      names.map((n, i) => `<sheet name="${xmlText(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("") +
      "</sheets></workbook>",
  );
  zip.file(
    "xl/_rels/workbook.xml.rels",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("") +
      `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
  );
  zip.file("xl/styles.xml", STYLES_XML);
  sheets.forEach((s, i) => zip.file(`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)));
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
