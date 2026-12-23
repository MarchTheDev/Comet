/**
 * Reading a spreadsheet (.xlsx / .xlsm / .ods) into plain rows of cells.
 *
 * A spreadsheet file is a zip of XML documents. This module never sees the
 * zip: whoever unzips it (fflate on the desktop, the same on mobile) hands
 * over the entries by name, and this turns them into sheets of cells. The
 * file is only ever read — nothing is written back, formulas show the value
 * Excel last calculated and kept in the file, and the formula itself is
 * kept alongside so a person can see where the number came from.
 *
 * Everything is bounded: files, entries, sheets, rows and columns all stop
 * at limits a reading view can actually show, and a sheet that was cut
 * short says so instead of quietly pretending to be whole.
 */

export type SpreadsheetCellKind = "text" | "number" | "date" | "percent" | "boolean" | "error";

export interface SpreadsheetCell {
  /** "B4" — the address the cell has in the sheet. */
  ref: string;
  row: number; // 0-based
  col: number; // 0-based
  /** What is shown in the grid: text as stored, a number as stored, a date as YYYY-MM-DD. */
  text: string;
  kind: SpreadsheetCellKind;
  /** The formula, without the leading "=", when the cell holds one. */
  formula?: string;
  /** The numeric value, for number/date/percent cells. */
  value?: number;
}

export interface SpreadsheetSheet {
  name: string;
  /** Dense rows up to the last row that holds anything; a null cell is an empty one. */
  rows: Array<Array<SpreadsheetCell | null>>;
  width: number;
  height: number;
  truncated: boolean;
}

export interface SpreadsheetBook {
  sheets: SpreadsheetSheet[];
  truncated: boolean;
}

export const SPREADSHEET_LIMITS = {
  /** Total size of the unzipped XML this module will look at. */
  totalBytes: 96 * 1024 * 1024,
  /** One XML entry. */
  entryBytes: 32 * 1024 * 1024,
  sheets: 64,
  rowsPerSheet: 10_000,
  colsPerSheet: 128,
  cellsPerSheet: 120_000,
  cellText: 65_536,
} as const;

const textEncoderCap = (value: string): string =>
  value.length > SPREADSHEET_LIMITS.cellText ? `${value.slice(0, SPREADSHEET_LIMITS.cellText)}…` : value;

/** 0 -> "A", 25 -> "Z", 26 -> "AA". */
export function columnLetter(col: number): string {
  let n = col + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** "B4" -> { row: 3, col: 1 }; null for anything else. */
export function parseCellRef(ref: string): { row: number; col: number } | null {
  const match = /^\$?([A-Za-z]+)\$?(\d+)$/.exec(ref.trim());
  if (!match) return null;
  let col = 0;
  for (const ch of match[1].toUpperCase()) col = col * 26 + (ch.charCodeAt(0) - 64);
  const row = Number.parseInt(match[2], 10);
  if (!Number.isSafeInteger(col) || col < 1 || !Number.isSafeInteger(row) || row < 1) return null;
  return { row: row - 1, col: col - 1 };
}

/**
 * An Excel serial date as text: "2026-12-23" for a whole day, "… 14:30" when
 * the serial carries a time, "14:30:05" for a bare time of day. The 1900
 * epoch is 1899-12-30 (which quietly absorbs Excel's fictitious 29 Feb 1900
 * for every date after it); the 1904 epoch is 1904-01-01.
 */
export function formatExcelSerial(serial: number, date1904 = false): string {
  if (!Number.isFinite(serial)) return "";
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const ms = epoch + Math.round(serial * 86_400_000);
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return String(serial);
  const pad = (n: number) => String(n).padStart(2, "0");
  const day = `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  const seconds = date.getUTCSeconds();
  const time = `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}${seconds ? `:${pad(seconds)}` : ""}`;
  const hasTime = date.getUTCHours() || date.getUTCMinutes() || seconds;
  if (serial < 1 && hasTime) return time;
  return hasTime ? `${day} ${time}` : day;
}

// --- small XML helpers (namespaces vary between producers) -------------------

type Xml = Element;

function localChildren(element: Xml, local: string): Xml[] {
  const out: Xml[] = [];
  for (const child of Array.from(element.childNodes)) {
    if (child.nodeType === 1 && (child as Xml).localName === local) out.push(child as Xml);
  }
  return out;
}

function descendants(element: Xml, local: string, out: Xml[] = []): Xml[] {
  for (const child of Array.from(element.childNodes)) {
    if (child.nodeType !== 1) continue;
    const node = child as Xml;
    if (node.localName === local) out.push(node);
    descendants(node, local, out);
  }
  return out;
}

function firstDescendant(element: Xml, local: string): Xml | null {
  return descendants(element, local)[0] ?? null;
}

function attr(element: Xml, local: string): string | null {
  for (const entry of Array.from(element.attributes)) {
    if (entry.localName === local) return entry.value;
  }
  return null;
}

function parseXml(bytes: Uint8Array): Xml {
  const source = new TextDecoder("utf-8").decode(bytes);
  if (!source.trim()) throw new Error("That spreadsheet holds an empty document.");
  const doc = new DOMParser().parseFromString(source, "application/xml");
  const problem = doc.getElementsByTagName("parsererror")[0];
  if (problem) throw new Error("That spreadsheet couldn't be read.");
  return doc.documentElement;
}

function allText(element: Xml): string {
  return element.textContent ?? "";
}

/** Every <t> run under an element (a rich-text shared string or inline string), joined. */
function runsText(element: Xml): string {
  const runs = descendants(element, "t");
  return runs.length ? runs.map(allText).join("") : allText(element);
}

// --- number formats -----------------------------------------------------------

const DATE_FORMAT_IDS = new Set([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 57,
]);
const PERCENT_FORMAT_IDS = new Set([9, 10]);

function looksLikeDateFormat(code: string): boolean {
  // Drop quoted literals, escapes and bracketed parts ([Red], [$$-409], [h]) first.
  const bare = code.replace(/"[^"]*"/g, "").replace(/\\./g, "").replace(/\[[^\]]*\]/g, "").toLowerCase();
  if (!bare) return false;
  if (/[yp]/.test(bare)) return true;
  // A bare m alone is a month or a minute; with a day or a clock it is a date/time.
  return /d/.test(bare) || /h/.test(bare) || /s/.test(bare) || /a\/p|am\/pm/.test(bare);
}

function looksLikePercentFormat(code: string): boolean {
  return code.replace(/"[^"]*"/g, "").includes("%");
}

type NumFmtKind = "date" | "percent" | "plain";

function formatKindForStyle(styles: { custom: Map<number, string>; cellXfs: number[] }, styleIndex: number): NumFmtKind {
  const id = styles.cellXfs[styleIndex] ?? 0;
  if (DATE_FORMAT_IDS.has(id)) return "date";
  if (PERCENT_FORMAT_IDS.has(id)) return "percent";
  const code = styles.custom.get(id);
  if (!code) return "plain";
  if (looksLikeDateFormat(code)) return "date";
  if (looksLikePercentFormat(code)) return "percent";
  return "plain";
}

function numberText(value: number, kind: NumFmtKind): string {
  if (kind === "percent") {
    const percent = value * 100;
    return `${Number.isInteger(percent) ? String(percent) : String(Math.round(percent * 1000) / 1000)}%`;
  }
  return String(value);
}

// --- building a sheet from sparse cells ---------------------------------------

function buildSheet(name: string, sparse: Map<string, SpreadsheetCell>): SpreadsheetSheet {
  let width = 0;
  let height = 0;
  for (const cell of sparse.values()) {
    width = Math.max(width, cell.col + 1);
    height = Math.max(height, cell.row + 1);
  }
  const rows: Array<Array<SpreadsheetCell | null>> = [];
  for (let r = 0; r < height; r += 1) {
    const row: Array<SpreadsheetCell | null> = new Array(width).fill(null);
    rows.push(row);
  }
  for (const cell of sparse.values()) rows[cell.row][cell.col] = cell;
  return { name, rows, width, height, truncated: false };
}

function putCell(
  sparse: Map<string, SpreadsheetCell>,
  book: { truncated: boolean },
  cell: SpreadsheetCell,
): boolean {
  const { row, col } = cell;
  if (row < 0 || col < 0 || row >= SPREADSHEET_LIMITS.rowsPerSheet || col >= SPREADSHEET_LIMITS.colsPerSheet) {
    book.truncated = true;
    return false;
  }
  if (!sparse.has(`${row}:${col}`) && sparse.size >= SPREADSHEET_LIMITS.cellsPerSheet) {
    book.truncated = true;
    return false;
  }
  // An empty cell carries nothing: it must not stretch the sheet to itself.
  if (cell.text === "" && !cell.formula) return true;
  sparse.set(`${row}:${col}`, cell);
  return true;
}

// --- .xlsx / .xlsm --------------------------------------------------------------

function parseXlsx(entries: Map<string, Uint8Array>): SpreadsheetBook {
  const workbookBytes = entries.get("xl/workbook.xml");
  if (!workbookBytes) throw new Error("That spreadsheet has no workbook.");
  const workbook = parseXml(workbookBytes);

  const date1904 = descendants(workbook, "workbookPr").some((node) => attr(node, "date1904") === "1" || attr(node, "date1904") === "true");

  const rels = new Map<string, string>();
  const relsBytes = entries.get("xl/_rels/workbook.xml.rels");
  if (relsBytes) {
    for (const rel of descendants(parseXml(relsBytes), "Relationship")) {
      const id = attr(rel, "Id");
      const target = attr(rel, "Target");
      if (id && target) rels.set(id, target.replace(/^\//, "").replace(/^xl\//, "xl/").startsWith("xl/") ? target.replace(/^\//, "") : `xl/${target.replace(/^\//, "")}`);
    }
  }

  const sharedStrings: string[] = [];
  const sharedBytes = entries.get("xl/sharedStrings.xml");
  if (sharedBytes) {
    for (const si of descendants(parseXml(sharedBytes), "si")) sharedStrings.push(textEncoderCap(runsText(si)));
  }

  const styles = { custom: new Map<number, string>(), cellXfs: [] as number[] };
  const stylesBytes = entries.get("xl/styles.xml");
  if (stylesBytes) {
    const stylesDoc = parseXml(stylesBytes);
    for (const fmt of descendants(stylesDoc, "numFmt")) {
      const id = Number(attr(fmt, "numFmtId"));
      const code = attr(fmt, "formatCode");
      if (Number.isInteger(id) && code) styles.custom.set(id, code);
    }
    const cellXfs = firstDescendant(stylesDoc, "cellXfs");
    if (cellXfs) {
      for (const xf of localChildren(cellXfs, "xf")) styles.cellXfs.push(Number(attr(xf, "numFmtId") ?? 0) || 0);
    }
  }

  const sheetNodes = descendants(workbook, "sheet");
  if (sheetNodes.length === 0) throw new Error("That spreadsheet holds no sheets.");

  const book = { truncated: false };
  const sheets: SpreadsheetSheet[] = [];
  for (const sheetNode of sheetNodes.slice(0, SPREADSHEET_LIMITS.sheets)) {
    const name = attr(sheetNode, "name") ?? `Sheet ${sheets.length + 1}`;
    const relId = attr(sheetNode, "id") ?? "";
    let target = rels.get(relId) ?? "";
    if (!target) {
      // No relationship to follow: sheets are conventionally sheet1, sheet2, … in order.
      target = `xl/worksheets/sheet${sheets.length + 1}.xml`;
    }
    if (target.startsWith("/")) target = target.slice(1);
    if (!target.startsWith("xl/")) target = `xl/${target}`;
    const bytes = entries.get(target);
    const sparse = new Map<string, SpreadsheetCell>();
    if (bytes) {
      const doc = parseXml(bytes);
      const sheetData = firstDescendant(doc, "sheetData");
      if (sheetData) {
        let implicitRow = 0;
        for (const rowNode of localChildren(sheetData, "row")) {
          const rowAttr = Number(attr(rowNode, "r"));
          const rowIndex = Number.isInteger(rowAttr) && rowAttr > 0 ? rowAttr - 1 : implicitRow;
          implicitRow = rowIndex + 1;
          let implicitCol = 0;
          for (const cellNode of localChildren(rowNode, "c")) {
            const ref = attr(cellNode, "r") ?? "";
            const located = parseCellRef(ref);
            const col = located && located.row === rowIndex ? located.col : implicitCol;
            implicitCol = col + 1;
            const type = attr(cellNode, "t") ?? "n";
            const styleIndex = Number(attr(cellNode, "s") ?? 0) || 0;
            const formulaNode = localChildren(cellNode, "f")[0];
            const formula = formulaNode ? textEncoderCap(allText(formulaNode).replace(/^=/, "")) : undefined;
            const valueNode = localChildren(cellNode, "v")[0];
            const raw = valueNode ? allText(valueNode) : "";
            const refOut = ref && located ? ref.toUpperCase() : `${columnLetter(col)}${rowIndex + 1}`;
            const base = { ref: refOut, row: rowIndex, col, ...(formula ? { formula } : {}) };
            if (type === "inlineStr") {
              const inline = localChildren(cellNode, "is")[0];
              const text = inline ? textEncoderCap(runsText(inline)) : "";
              putCell(sparse, book, { ...base, text, kind: "text" });
            } else if (type === "s") {
              const index = Number.parseInt(raw, 10);
              const text = Number.isInteger(index) && sharedStrings[index] !== undefined ? sharedStrings[index] : "";
              putCell(sparse, book, { ...base, text, kind: "text" });
            } else if (type === "str" || type === "e") {
              putCell(sparse, book, { ...base, text: textEncoderCap(raw), kind: type === "e" ? "error" : "text" });
            } else if (type === "b") {
              putCell(sparse, book, { ...base, text: raw === "1" || /^true$/i.test(raw) ? "TRUE" : "FALSE", kind: "boolean" });
            } else {
              if (raw.trim() === "" && !formula) continue;
              const numeric = Number(raw);
              if (!Number.isFinite(numeric)) {
                putCell(sparse, book, { ...base, text: textEncoderCap(raw), kind: "text" });
                continue;
              }
              const fmt = formatKindForStyle(styles, styleIndex);
              if (fmt === "date") putCell(sparse, book, { ...base, text: formatExcelSerial(numeric, date1904), kind: "date", value: numeric });
              else if (fmt === "percent") putCell(sparse, book, { ...base, text: numberText(numeric, "percent"), kind: "percent", value: numeric });
              else putCell(sparse, book, { ...base, text: raw.trim() === "" ? String(numeric) : raw, kind: "number", value: numeric });
            }
          }
        }
      }
    }
    const sheet = buildSheet(name, sparse);
    sheet.truncated = book.truncated;
    sheets.push(sheet);
  }
  if (sheetNodes.length > SPREADSHEET_LIMITS.sheets) book.truncated = true;
  return { sheets, truncated: book.truncated };
}

// --- .ods -----------------------------------------------------------------------

function parseOds(entries: Map<string, Uint8Array>): SpreadsheetBook {
  const bytes = entries.get("content.xml");
  if (!bytes) throw new Error("That spreadsheet has no content.");
  const doc = parseXml(bytes);
  const tables = descendants(doc, "table").filter((node) => node.localName === "table");
  if (tables.length === 0) throw new Error("That spreadsheet holds no sheets.");

  const book = { truncated: false };
  const sheets: SpreadsheetSheet[] = tables.slice(0, SPREADSHEET_LIMITS.sheets).map((table, tableIndex) => {
    const name = attr(table, "name") ?? `Sheet ${tableIndex + 1}`;
    const sparse = new Map<string, SpreadsheetCell>();
    let rowIndex = 0;
    for (const rowNode of localChildren(table, "table-row")) {
      const rowRepeat = Math.min(Number(attr(rowNode, "number-rows-repeated") ?? 1) || 1, 1_000_000);
      const rowCells = localChildren(rowNode, "table-cell").concat(localChildren(rowNode, "covered-table-cell"));
      // Work the repeated count down lazily: thousands of repeated empty rows
      // are common, and only a later row with something in it makes them real.
      let firstRow = rowIndex;
      // Expand columns once, with their repeats capped by the column limit.
      const expanded: Array<{ node: Xml; col: number }> = [];
      let col = 0;
      for (const cellNode of rowCells) {
        const repeat = Math.min(Number(attr(cellNode, "number-columns-repeated") ?? 1) || 1, SPREADSHEET_LIMITS.colsPerSheet);
        for (let i = 0; i < repeat && col < SPREADSHEET_LIMITS.colsPerSheet; i += 1, col += 1) expanded.push({ node: cellNode, col });
        if (col >= SPREADSHEET_LIMITS.colsPerSheet) break;
      }
      const rowHasSomething = expanded.some(({ node }) => cellHasContent(node));
      const rowsToWrite = rowHasSomething ? Math.min(rowRepeat, SPREADSHEET_LIMITS.rowsPerSheet) : 0;
      for (let r = 0; r < rowsToWrite; r += 1) {
        for (const { node, col: c } of expanded) {
          const cell = odsCell(node, firstRow + r, c);
          if (cell) putCell(sparse, book, cell);
          if (sparse.size >= SPREADSHEET_LIMITS.cellsPerSheet) break;
        }
        if (sparse.size >= SPREADSHEET_LIMITS.cellsPerSheet) break;
      }
      rowIndex = firstRow + Math.min(rowRepeat, SPREADSHEET_LIMITS.rowsPerSheet);
      if (rowRepeat > SPREADSHEET_LIMITS.rowsPerSheet) book.truncated = true;
      if (rowIndex >= SPREADSHEET_LIMITS.rowsPerSheet && rowHasSomething) book.truncated = true;
    }
    const sheet = buildSheet(name, sparse);
    sheet.truncated = book.truncated;
    return sheet;
  });
  if (tables.length > SPREADSHEET_LIMITS.sheets) book.truncated = true;
  return { sheets, truncated: book.truncated };
}

function cellHasContent(cellNode: Xml): boolean {
  const type = attr(cellNode, "value-type");
  if (attr(cellNode, "value") !== null || attr(cellNode, "date-value") !== null || attr(cellNode, "formula")) return true;
  if (type === "string" && allText(cellNode).trim()) return true;
  return descendants(cellNode, "p").some((p) => allText(p).trim() !== "");
}

function odsCell(cellNode: Xml, row: number, col: number): SpreadsheetCell | null {
  const type = attr(cellNode, "value-type") ?? "";
  const formulaRaw = attr(cellNode, "formula");
  const formula = formulaRaw ? textEncoderCap(formulaRaw.replace(/^[a-z]+:/i, "").replace(/^=/, "")) : undefined;
  const ref = `${columnLetter(col)}${row + 1}`;
  const base = { ref, row, col, ...(formula ? { formula } : {}) };
  const paragraphs = descendants(cellNode, "p").map((p) => allText(p));
  const shownText = paragraphs.length > 1 ? paragraphs.join("\n") : (paragraphs[0] ?? "");
  if (type === "float" || type === "percentage") {
    const numeric = Number(attr(cellNode, "value"));
    if (Number.isFinite(numeric)) {
      return type === "percentage"
        ? { ...base, text: numberText(numeric, "percent"), kind: "percent", value: numeric }
        : { ...base, text: attr(cellNode, "value") ?? String(numeric), kind: "number", value: numeric };
    }
  }
  if (type === "date") {
    const iso = attr(cellNode, "date-value") ?? "";
    const parsed = Date.parse(iso);
    if (!Number.isNaN(parsed)) {
      const date = new Date(parsed);
      const pad = (n: number) => String(n).padStart(2, "0");
      const hasTime = date.getUTCHours() || date.getUTCMinutes() || date.getUTCSeconds();
      const day = `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
      return { ...base, text: hasTime ? `${day} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}` : day, kind: "date" };
    }
    return { ...base, text: textEncoderCap(shownText), kind: "date" };
  }
  if (type === "boolean") {
    return { ...base, text: attr(cellNode, "boolean-value") === "true" ? "TRUE" : "FALSE", kind: "boolean" };
  }
  if (type === "time") {
    const iso = attr(cellNode, "time-value") ?? shownText;
    return { ...base, text: textEncoderCap(iso.replace(/^PT/, "").replace(/H$/, ":00").replace(/M$/, "").replace(/S$/, "") || shownText), kind: "text" };
  }
  if (!shownText && !formula) return null;
  return { ...base, text: textEncoderCap(shownText), kind: "text" };
}

// --- entry point ------------------------------------------------------------------

export interface SpreadsheetMatch {
  sheet: string;
  ref: string;
  row: number;
  col: number;
  text: string;
}

/** Every cell whose shown text (or formula) contains the query, case-insensitively, capped. */
export function searchSpreadsheet(book: SpreadsheetBook, query: string, limit = 500): SpreadsheetMatch[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const out: SpreadsheetMatch[] = [];
  for (const sheet of book.sheets) {
    for (const row of sheet.rows) {
      for (const cell of row) {
        if (!cell) continue;
        if (cell.text.toLowerCase().includes(needle) || (cell.formula ?? "").toLowerCase().includes(needle)) {
          out.push({ sheet: sheet.name, ref: cell.ref, row: cell.row, col: cell.col, text: cell.text });
          if (out.length >= limit) return out;
        }
      }
    }
  }
  return out;
}

/**
 * Read a spreadsheet from the entries of its zip. The right reader is chosen
 * by what the file holds, not only by its name, so a workbook saved under an
 * odd extension still opens; a name is only a hint for the error message.
 */
export function parseSpreadsheet(entries: Map<string, Uint8Array>, fileName = ""): SpreadsheetBook {
  if (typeof DOMParser === "undefined") throw new Error("This device can't read spreadsheet files.");
  let total = 0;
  for (const bytes of entries.values()) {
    total += bytes.byteLength;
    if (bytes.byteLength > SPREADSHEET_LIMITS.entryBytes) throw new Error("That spreadsheet is too large to preview safely.");
    if (total > SPREADSHEET_LIMITS.totalBytes) throw new Error("That spreadsheet is too large to preview safely.");
  }
  // Normalise keys: producers write "xl/workbook.xml", "/xl/workbook.xml" or "xl\workbook.xml".
  const clean = new Map<string, Uint8Array>();
  for (const [name, bytes] of entries) clean.set(name.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\//, ""), bytes);
  if (clean.has("xl/workbook.xml")) return parseXlsx(clean);
  if (clean.has("content.xml")) return parseOds(clean);
  const lower = fileName.toLowerCase();
  if (/\.(?:ods|fods)$/.test(lower)) throw new Error("That spreadsheet couldn't be read.");
  if (/\.(?:xls)$/.test(lower)) {
    throw new Error("This is an old Excel (.xls) file. Comet can read .xlsx, .xlsm and .ods here — open it in a spreadsheet app to convert it.");
  }
  throw new Error("That spreadsheet couldn't be read.");
}
