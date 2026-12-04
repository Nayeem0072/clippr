// Sheet pastes: language "sheet", content = JSON
//   { "type": "clippr-sheet", "version": 1, "header": true, "rows": [["Name", "Qty"], ["Bolts", "4"]] }
// Mirrors backend/src/lib/sheet.ts. Formulas are in ./sheetFormula (an identical copy of the backend's).

import { SHEET_MAX_COLS, SHEET_MAX_ROWS, displayValue, evaluateSheet, formatNumber, isError, type CellValue } from "./sheetFormula";

export const SHEET_LANGUAGE = "sheet";
export const SHEET_TYPE = "clippr-sheet";
export const MAX_SHEET_CELL_LENGTH = 1000;

export const isSheetDoc = (language: string | null | undefined) => language === SHEET_LANGUAGE;

export interface Sheet {
  header: boolean;
  rows: string[][];
}

/** Trims trailing empty rows/columns and pads rows to one width; at least 1×1. */
export function normalizeRows(rows: string[][]): string[][] {
  let height = rows.length;
  while (height > 0 && rows[height - 1].every((v) => v === "")) height--;
  let width = 0;
  for (let r = 0; r < height; r++) {
    for (let c = rows[r].length - 1; c >= width; c--) {
      if (rows[r][c] !== "") { width = c + 1; break; }
    }
  }
  height = Math.max(height, 1);
  width = Math.max(width, 1);
  return Array.from({ length: height }, (_, r) => Array.from({ length: width }, (_, c) => rows[r]?.[c] ?? ""));
}

/** The sheet in `content`. Lenient: anything unreadable is an empty sheet. */
export function parseSheet(content: string | null | undefined): Sheet {
  try {
    const d = JSON.parse(content ?? "");
    if (d && d.type === SHEET_TYPE && Array.isArray(d.rows)) {
      const rows = (d.rows as unknown[]).map((r) =>
        Array.isArray(r) ? r.map((v) => (v === null || v === undefined ? "" : String(v))) : []
      );
      return { header: d.header === true, rows: normalizeRows(rows) };
    }
  } catch {
    /* not a sheet */
  }
  return { header: true, rows: [[""]] };
}

export function serializeSheet(sheet: Sheet): string {
  return JSON.stringify({ type: SHEET_TYPE, version: 1, header: sheet.header, rows: normalizeRows(sheet.rows) });
}

/** A new sheet: a header row, nothing typed yet. */
export const EMPTY_SHEET = serializeSheet({ header: true, rows: [[""]] });

export function isSheetEmpty(content: string | null | undefined): boolean {
  return parseSheet(content).rows.every((r) => r.every((v) => !v.trim()));
}

export interface CellChange {
  row: number;
  col: number;
  value: string;
}

/** Applies cell changes, growing the grid if a change lands past its edge. */
export function applyCellChanges(rows: string[][], changes: CellChange[]): string[][] {
  const grid = rows.map((r) => [...r]);
  for (const ch of changes) {
    while (grid.length <= ch.row) grid.push([]);
    const row = grid[ch.row];
    while (row.length <= ch.col) row.push("");
    row[ch.col] = ch.value;
  }
  return grid;
}

/**
 * Splits delimited text into rows of cells, the way spreadsheets write it: a cell may be
 * "quoted" to hold the delimiter, newlines or quotes ("" is one quote). \r\n and \r count as
 * line breaks; one trailing line break is ignored.
 */
export function parseDelimited(text: string, delim: string): string[][] {
  const src = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let i = 0;
  let quoted = false;
  let atStart = true;
  while (i < src.length) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i += 2; continue; }
        quoted = false;
        i++;
        continue;
      }
      cell += ch;
      i++;
      continue;
    }
    if (ch === '"' && atStart) { quoted = true; atStart = false; i++; continue; }
    if (ch === delim) { row.push(cell); cell = ""; atStart = true; i++; continue; }
    if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; atStart = true; i++; continue; }
    cell += ch;
    atStart = false;
    i++;
  }
  row.push(cell);
  rows.push(row);
  return rows;
}

/**
 * Cells pasted from Excel, Google Sheets or Numbers: tab-separated, one row per line. Returns
 * null for plain text with no tab or newline, which goes into a single cell instead.
 */
export function parsePastedGrid(text: string): string[][] | null {
  if (!text.includes("\t") && !/[\r\n]./.test(text)) return null;
  return parseDelimited(text, "\t").map((r) => r.map((v) => v.slice(0, MAX_SHEET_CELL_LENGTH)));
}

/** Tab, else semicolon (Excel's CSV in many locales), else comma: whichever the first line uses most. */
export function detectDelimiter(text: string): string {
  const first = (text.replace(/^\uFEFF/, "").split(/\r?\n/)[0] ?? "").replace(/"[^"]*"/g, "");
  const count = (d: string) => first.split(d).length - 1;
  if (count("\t") > 0) return "\t";
  return count(";") > count(",") ? ";" : ",";
}

/**
 * A CSV / TSV file as sheet rows (normalised), clipped to the sheet limits. `truncated` says
 * whether rows, columns or cell text had to be cut.
 */
export function parseCsv(text: string): { rows: string[][]; truncated: boolean } {
  const body = text.replace(/^\uFEFF/, "");
  const all = parseDelimited(body, detectDelimiter(body));
  let truncated = all.length > SHEET_MAX_ROWS;
  const rows = all.slice(0, SHEET_MAX_ROWS).map((r) => {
    if (r.length > SHEET_MAX_COLS) truncated = true;
    return r.slice(0, SHEET_MAX_COLS).map((v) => {
      if (v.length > MAX_SHEET_CELL_LENGTH) truncated = true;
      return v.slice(0, MAX_SHEET_CELL_LENGTH);
    });
  });
  return { rows: normalizeRows(rows), truncated };
}

/** A header row looks like: every cell of the first row is text, and the second row has a number. */
export function looksLikeHeader(rows: string[][]): boolean {
  if (rows.length < 2) return false;
  const isNum = (v: string) => v.trim() !== "" && !Number.isNaN(Number(v));
  return rows[0].every((v) => v.trim() === "" || !isNum(v)) && rows[0].some((v) => v.trim()) && rows[1].some(isNum);
}

const tsvCell = (v: string) => (/[\t\n"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const csvCell = (v: string) => (/[,\n"]/.test(v) || /^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** What a grid of computed values shows, as text. */
export function displayGrid(values: CellValue[][]): string[][] {
  return values.map((r) => r.map(displayValue));
}

/** Tab-separated text, which pastes into Excel or Google Sheets as cells. */
export function toTsv(grid: string[][]): string {
  return grid.map((r) => r.map(tsvCell).join("\t")).join("\n");
}

/** CSV of the computed values (what the sheet shows). */
export function sheetCsv(content: string): string {
  return displayGrid(evaluateSheet(parseSheet(content).rows)).map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** Tab-separated computed values, for "Copy". */
export function sheetTsv(content: string): string {
  return toTsv(displayGrid(evaluateSheet(parseSheet(content).rows)));
}

/** "Rows 3–5" style helpers for the editor toolbar. */
export function insertRow(rows: string[][], at: number): string[][] {
  const width = Math.max(1, ...rows.map((r) => r.length));
  const next = rows.map((r) => [...r]);
  while (next.length < at) next.push(Array(width).fill(""));
  next.splice(at, 0, Array(width).fill(""));
  return next;
}

export function deleteRow(rows: string[][], at: number): string[][] {
  return rows.filter((_, i) => i !== at);
}

export function insertCol(rows: string[][], at: number): string[][] {
  return rows.map((r) => {
    const next = [...r];
    while (next.length < at) next.push("");
    next.splice(at, 0, "");
    return next;
  });
}

export function deleteCol(rows: string[][], at: number): string[][] {
  return rows.map((r) => r.filter((_, i) => i !== at));
}

/**
 * Sorts rows by one column (numbers as numbers, then text, blanks last), keeping the header row
 * on top. Sorts what cells show, so formulas move with their row but keep their references.
 */
export function sortByColumn(sheet: Sheet, col: number, dir: "asc" | "desc"): string[][] {
  const rows = normalizeRows(sheet.rows);
  const values = evaluateSheet(rows);
  const start = sheet.header ? 1 : 0;
  const idx = rows.map((_, i) => i).slice(start);
  const key = (i: number) => values[i][col];
  idx.sort((a, b) => {
    const x = key(a);
    const y = key(b);
    const blank = (v: CellValue | undefined) => v === undefined || v === "";
    if (blank(x) || blank(y)) return blank(x) === blank(y) ? a - b : blank(x) ? 1 : -1;
    let d: number;
    if (typeof x === "number" && typeof y === "number") d = x - y;
    else if (typeof x === "number") d = -1;
    else if (typeof y === "number") d = 1;
    else d = displayValue(x!).localeCompare(displayValue(y!), undefined, { numeric: true, sensitivity: "base" });
    return (dir === "asc" ? d : -d) || a - b;
  });
  return [...rows.slice(0, start), ...idx.map((i) => rows[i])];
}

export interface SelectionStats {
  /** Non-empty cells in the selection (text, numbers and errors). */
  count: number;
  /** How many of them are numbers (formulas count by their result). */
  numbers: number;
  sum: number;
  average: number;
  min: number;
  max: number;
}

/**
 * What a spreadsheet shows for a selected range, like Google Sheets' corner box: the sum,
 * average, min and max of its numbers, and how many cells it has. Null for a single cell or an
 * all-empty selection. The range is clipped to the data, so a selection running into the blank
 * spare rows doesn't walk empty cells.
 */
export function selectionStats(values: CellValue[][], top: number, left: number, bottom: number, right: number): SelectionStats | null {
  if (top === bottom && left === right) return null;
  const lastRow = Math.min(bottom, values.length - 1);
  let count = 0;
  let numbers = 0;
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;
  for (let r = top; r <= lastRow; r++) {
    const row = values[r];
    const lastCol = Math.min(right, row.length - 1);
    for (let c = left; c <= lastCol; c++) {
      const v = row[c];
      if (v === "") continue;
      count++;
      if (typeof v === "number" && !isError(v)) {
        numbers++;
        sum += v;
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
  }
  if (count === 0) return null;
  return { count, numbers, sum, average: numbers ? sum / numbers : 0, min: numbers ? min : 0, max: numbers ? max : 0 };
}

/** A figure for the selection bar: float noise removed, averages to at most 2 decimals. */
export function formatStat(n: number, decimals?: number): string {
  if (decimals !== undefined && !Number.isInteger(n)) return formatNumber(Math.round(n * 10 ** decimals) / 10 ** decimals);
  return formatNumber(n);
}
