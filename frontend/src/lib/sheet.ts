// Sheet pastes: language "sheet", content = JSON with one or more tabs:
//   v2: { "type": "clippr-sheet", "version": 2, "sheets": [{ "name": "Budget", "header": true, "rows": [["Name", "Qty"]] }] }
//   v1: { "type": "clippr-sheet", "version": 1, "header": true, "rows": [["Name", "Qty"], ["Bolts", "4"]] }
// v1 reads as one tab "Sheet1", and a lone "Sheet1" tab is written as v1 (like the backend).
// Mirrors backend/src/lib/sheet.ts (there parseSheet returns the workbook; here parseWorkbook does,
// and parseSheet gives one tab). Formulas are in ./sheetFormula (an identical copy of the
// backend's) and only see their own tab.

import { SHEET_MAX_COLS, SHEET_MAX_ROWS, displayValue, evaluateSheet, formatNumber, isError, type CellValue } from "./sheetFormula";

export const SHEET_LANGUAGE = "sheet";
export const SHEET_TYPE = "clippr-sheet";
export const MAX_SHEET_CELL_LENGTH = 1000;

export const isSheetDoc = (language: string | null | undefined) => language === SHEET_LANGUAGE;

export const MAX_SHEET_TABS = 20;
export const MAX_TAB_NAME = 40;
export const DEFAULT_TAB_NAME = "Sheet1";

/** One grid. */
export interface Sheet {
  header: boolean;
  rows: string[][];
}

/** A named grid: one tab. */
export interface SheetTab extends Sheet {
  name: string;
}

/** A sheet paste's tabs, in order (at least one). */
export interface Workbook {
  sheets: SheetTab[];
}

export function workbookOf(sheet: Sheet, name = DEFAULT_TAB_NAME): Workbook {
  return { sheets: [{ name, header: sheet.header, rows: sheet.rows }] };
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

const readRows = (rows: unknown): string[][] =>
  normalizeRows(
    Array.isArray(rows)
      ? rows.map((r) => (Array.isArray(r) ? r.map((v) => (v === null || v === undefined ? "" : String(v))) : []))
      : []
  );

/** Makes tab names usable: no "!", at most 40 characters, not blank, unique ignoring case. */
function fixTabNames(names: unknown[]): string[] {
  const used = new Set<string>();
  return names.map((raw, i) => {
    let base = typeof raw === "string" ? raw.replace(/!/g, "").trim().slice(0, MAX_TAB_NAME).trim() : "";
    if (!base) base = `Sheet${i + 1}`;
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base.slice(0, MAX_TAB_NAME - 6).trim()} (${n})`;
    used.add(name.toLowerCase());
    return name;
  });
}

/** The workbook in `content`. Lenient: anything unreadable is one empty tab; bad names are fixed. */
export function parseWorkbook(content: string | null | undefined): Workbook {
  try {
    const d = JSON.parse(content ?? "");
    if (d && d.type === SHEET_TYPE && Array.isArray(d.sheets) && d.sheets.length) {
      const tabs = (d.sheets as unknown[]).slice(0, MAX_SHEET_TABS).map((t) => (t && typeof t === "object" ? t : {})) as {
        name?: unknown; header?: unknown; rows?: unknown;
      }[];
      const names = fixTabNames(tabs.map((t) => t.name));
      return { sheets: tabs.map((t, i) => ({ name: names[i], header: t.header === true, rows: readRows(t.rows) })) };
    }
    if (d && d.type === SHEET_TYPE && Array.isArray(d.rows)) {
      return workbookOf({ header: d.header === true, rows: readRows(d.rows) });
    }
  } catch {
    /* not a sheet */
  }
  return workbookOf({ header: true, rows: [[""]] });
}

/** One tab of the workbook in `content` (the first if `tab` is out of range). */
export function parseSheet(content: string | null | undefined, tab = 0): SheetTab {
  const { sheets } = parseWorkbook(content);
  return sheets[tab] ?? sheets[0];
}

export function serializeWorkbook(wb: Workbook): string {
  const tabs = wb.sheets;
  if (tabs.length === 1 && tabs[0].name === DEFAULT_TAB_NAME) {
    return JSON.stringify({ type: SHEET_TYPE, version: 1, header: tabs[0].header, rows: normalizeRows(tabs[0].rows) });
  }
  return JSON.stringify({
    type: SHEET_TYPE,
    version: 2,
    sheets: tabs.map((t) => ({ name: t.name, header: t.header, rows: normalizeRows(t.rows) })),
  });
}

/** A one-tab sheet's stored form. */
export function serializeSheet(sheet: Sheet): string {
  return serializeWorkbook(workbookOf(sheet));
}

/** Why `name` can't be the name of tab `self` (null if it can). */
export function tabNameError(wb: Workbook, name: string, self = -1): string | null {
  const n = name.trim();
  if (!n) return "A tab needs a name";
  if (n.length > MAX_TAB_NAME) return `At most ${MAX_TAB_NAME} characters`;
  if (n.includes("!")) return 'Tab names can\'t contain "!"';
  if (wb.sheets.some((t, i) => i !== self && t.name.toLowerCase() === n.toLowerCase())) return "Another tab has that name";
  return null;
}

/** "Sheet<n>" for a new tab, the first n past the tab count that's free. */
export function nextTabName(wb: Workbook): string {
  for (let n = wb.sheets.length + 1; ; n++) {
    const name = `Sheet${n}`;
    if (!wb.sheets.some((t) => t.name.toLowerCase() === name.toLowerCase())) return name;
  }
}

export const tabHasData = (tab: Sheet) => tab.rows.some((r) => r.some((v) => v.trim()));

/** Adds an empty tab at the end (or `at`). Unchanged at the tab limit. */
export function addTab(wb: Workbook, at = wb.sheets.length): Workbook {
  if (wb.sheets.length >= MAX_SHEET_TABS) return wb;
  const sheets = [...wb.sheets];
  sheets.splice(at, 0, { name: nextTabName(wb), header: true, rows: [[""]] });
  return { sheets };
}

export function renameTab(wb: Workbook, i: number, name: string): Workbook {
  return { sheets: wb.sheets.map((t, n) => (n === i ? { ...t, name: name.trim() } : t)) };
}

/** Removes a tab; the last one can't go. */
export function deleteTab(wb: Workbook, i: number): Workbook {
  if (wb.sheets.length <= 1) return wb;
  return { sheets: wb.sheets.filter((_, n) => n !== i) };
}

/** Moves tab `i` one place left (-1) or right (1). */
export function moveTab(wb: Workbook, i: number, dir: -1 | 1): Workbook {
  const j = i + dir;
  if (j < 0 || j >= wb.sheets.length) return wb;
  const sheets = [...wb.sheets];
  [sheets[i], sheets[j]] = [sheets[j], sheets[i]];
  return { sheets };
}

/** The workbook with tab `i` replaced. */
export function withTab(wb: Workbook, i: number, tab: Partial<Sheet>): Workbook {
  return { sheets: wb.sheets.map((t, n) => (n === i ? { ...t, ...tab } : t)) };
}

/** A new sheet: a header row, nothing typed yet. */
export const EMPTY_SHEET = serializeSheet({ header: true, rows: [[""]] });

/** No tab has anything typed in it. */
export function isSheetEmpty(content: string | null | undefined): boolean {
  return !parseWorkbook(content).sheets.some(tabHasData);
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

/** CSV of one tab's computed values (what the sheet shows). */
export function sheetCsv(content: string, tab = 0): string {
  return displayGrid(evaluateSheet(parseSheet(content, tab).rows)).map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** One tab's tab-separated computed values, for "Copy". */
export function sheetTsv(content: string, tab = 0): string {
  return toTsv(displayGrid(evaluateSheet(parseSheet(content, tab).rows)));
}

/** A download name for a sheet's CSV: the tab's name is added when there are several tabs. */
export function sheetCsvName(title: string, content: string, tab = 0): string {
  const { sheets } = parseWorkbook(content);
  const name = sheets.length > 1 ? `${title} - ${(sheets[tab] ?? sheets[0]).name}` : title;
  return `${name}.csv`;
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
