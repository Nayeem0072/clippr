// Sheet pastes: `language = "sheet"`, `content` = JSON. A paste holds one or more tabs:
//   v2: { "type": "clippr-sheet", "version": 2, "sheets": [{ "name": "Budget", "header": true, "rows": [["Name", "Qty"]] }] }
//   v1: { "type": "clippr-sheet", "version": 1, "header": true, "rows": [["Name", "Qty"], ["Bolts", "12"]] }
// v1 reads as one tab named "Sheet1", and a workbook that is just that one tab is still written as
// v1, so sheets nobody gave tabs never change shape. Formulas only see their own tab.
// Cells hold raw text; a cell starting with "=" is a formula (lib/sheetFormula.ts).
// Kept environment-neutral (no Buffer) so frontend/src/lib/sheet.ts can share the same code.

import {
  SHEET_MAX_COLS, SHEET_MAX_ROWS, colName, displayValue, evaluateSheet, isFormula, parseRef, refName,
} from "./sheetFormula.js";

export { SHEET_MAX_COLS, SHEET_MAX_ROWS, colName, parseRef, refName };

export const SHEET_LANGUAGE = "sheet";
export const SHEET_TYPE = "clippr-sheet";
export const MAX_SHEET_CELL_LENGTH = 1000;
export const MAX_SHEET_BYTES = 512_000;
export const MAX_SHEET_TABS = 20;
export const MAX_TAB_NAME = 40;
export const DEFAULT_TAB_NAME = "Sheet1";

/** One grid. */
export interface Sheet {
  header: boolean;
  rows: string[][];
}

/** A named grid: one tab of a sheet paste. */
export interface SheetTab extends Sheet {
  name: string;
}

/** A sheet paste's content: its tabs, in order (at least one). */
export interface Workbook {
  sheets: SheetTab[];
}

/** A one-tab workbook. */
export function workbookOf(sheet: Sheet, name = DEFAULT_TAB_NAME): Workbook {
  return { sheets: [{ name, header: sheet.header, rows: sheet.rows }] };
}

/** Why a tab name can't be used (null if it can). "!" is kept free for cross-tab refs later. */
export function tabNameError(name: string): string | null {
  const n = name.trim();
  if (!n) return "A tab needs a name";
  if (n.length > MAX_TAB_NAME) return `Tab names can be at most ${MAX_TAB_NAME} characters`;
  if (n.includes("!")) return 'Tab names can\'t contain "!"';
  return null;
}

/**
 * Finds a tab by name (case ignored) or 1-based number (a number, or digits as text).
 * Returns its 0-based index, or -1.
 */
export function findTab(wb: Workbook, which: string | number): number {
  if (typeof which === "number" || /^\d+$/.test(which.trim())) {
    const n = Number(which);
    return Number.isInteger(n) && n >= 1 && n <= wb.sheets.length ? n - 1 : -1;
  }
  const key = which.trim().toLowerCase();
  return wb.sheets.findIndex((t) => t.name.toLowerCase() === key);
}

export function isSheet(language: string | null | undefined): boolean {
  return language === SHEET_LANGUAGE;
}

const byteLength = (s: string) => new TextEncoder().encode(s).length;

function cellText(v: unknown): string | null {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v.replace(/\r\n?/g, "\n");
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return null;
}

/**
 * Trims trailing empty rows and columns and pads every row to the same width; the result is at
 * least 1×1. Returns null if a row isn't an array or a cell isn't text, a number or empty.
 */
export function normalizeRows(rows: unknown): string[][] | null {
  if (!Array.isArray(rows)) return null;
  const grid: string[][] = [];
  for (const row of rows) {
    if (!Array.isArray(row)) return null;
    const cells: string[] = [];
    for (const v of row) {
      const t = cellText(v);
      if (t === null) return null;
      cells.push(t);
    }
    grid.push(cells);
  }
  let height = grid.length;
  while (height > 0 && grid[height - 1].every((v) => v === "")) height--;
  let width = 0;
  for (let r = 0; r < height; r++) {
    for (let c = grid[r].length - 1; c >= width; c--) {
      if (grid[r][c] !== "") { width = c + 1; break; }
    }
  }
  height = Math.max(height, 1);
  width = Math.max(width, 1);
  return Array.from({ length: height }, (_, r) =>
    Array.from({ length: width }, (_, c) => grid[r]?.[c] ?? "")
  );
}

/** The stored form: v1 for a lone "Sheet1" tab (how every sheet looked before tabs), else v2. */
export function serializeSheet(wb: Workbook): string {
  const tabs = wb.sheets;
  if (tabs.length === 1 && tabs[0].name === DEFAULT_TAB_NAME) {
    return JSON.stringify({ type: SHEET_TYPE, version: 1, header: tabs[0].header, rows: tabs[0].rows });
  }
  return JSON.stringify({
    type: SHEET_TYPE,
    version: 2,
    sheets: tabs.map((t) => ({ name: t.name, header: t.header, rows: t.rows })),
  });
}

/**
 * The workbook in `content`, or null if it isn't one. Normalises each grid but doesn't check
 * limits or tab names (checkSheet does). A tab without a name is called "Sheet<n>".
 */
export function parseSheet(content: string): Workbook | null {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const d = data as { type?: unknown; header?: unknown; rows?: unknown; sheets?: unknown };
  if (d.type !== SHEET_TYPE) return null;
  if (d.sheets !== undefined) {
    if (!Array.isArray(d.sheets) || d.sheets.length === 0) return null;
    const sheets: SheetTab[] = [];
    for (const [i, t] of d.sheets.entries()) {
      if (!t || typeof t !== "object") return null;
      const tab = t as { name?: unknown; header?: unknown; rows?: unknown };
      const rows = normalizeRows(tab.rows);
      if (!rows) return null;
      const name = tab.name === undefined || tab.name === null ? `Sheet${i + 1}` : typeof tab.name === "string" ? tab.name.trim() : null;
      if (name === null) return null;
      sheets.push({ name, header: tab.header === true, rows });
    }
    return { sheets };
  }
  const rows = normalizeRows(d.rows);
  if (!rows) return null;
  return workbookOf({ header: d.header === true, rows });
}

export type SheetResult =
  | { ok: true; sheet: Workbook; content: string; text: string }
  | { ok: false; error: string };

/** Checks the limits and tab names of an already-parsed workbook and returns its stored form. */
export function checkSheet(wb: Workbook): SheetResult {
  if (!Array.isArray(wb.sheets) || wb.sheets.length === 0) return { ok: false, error: "A sheet needs at least one tab" };
  if (wb.sheets.length > MAX_SHEET_TABS) return { ok: false, error: `A sheet can have at most ${MAX_SHEET_TABS} tabs` };
  const multi = wb.sheets.length > 1;
  const seen = new Set<string>();
  const sheets: SheetTab[] = [];
  for (const tab of wb.sheets) {
    const name = typeof tab.name === "string" ? tab.name.trim() : "";
    const nameError = tabNameError(name);
    if (nameError) return { ok: false, error: nameError };
    if (seen.has(name.toLowerCase())) return { ok: false, error: `Two tabs are called "${name}"` };
    seen.add(name.toLowerCase());
    const where = multi ? ` (tab "${name}")` : "";
    const rows = normalizeRows(tab.rows);
    if (!rows) return { ok: false, error: `Each sheet row must be a list of cells${where}` };
    if (rows.length > SHEET_MAX_ROWS) return { ok: false, error: `A sheet can have at most ${SHEET_MAX_ROWS} rows${where}` };
    if (rows[0].length > SHEET_MAX_COLS) return { ok: false, error: `A sheet can have at most ${SHEET_MAX_COLS} columns${where}` };
    for (const row of rows) {
      for (const v of row) {
        if (v.length > MAX_SHEET_CELL_LENGTH) {
          return { ok: false, error: `Sheet cells can be at most ${MAX_SHEET_CELL_LENGTH} characters${where}` };
        }
      }
    }
    sheets.push({ name, header: tab.header === true, rows });
  }
  const normal: Workbook = { sheets };
  const content = serializeSheet(normal);
  if (byteLength(content) > MAX_SHEET_BYTES) return { ok: false, error: "Sheet is too large (max 500 KB)" };
  return { ok: true, sheet: normal, content, text: workbookText(normal) };
}

/** Validates a sheet's content and returns its normalised content and searchable text. */
export function validateSheet(content: unknown): SheetResult {
  if (typeof content !== "string" || !content.trim()) return { ok: false, error: "content is required" };
  if (byteLength(content) > MAX_SHEET_BYTES * 2) return { ok: false, error: "Sheet is too large (max 500 KB)" };
  const sheet = parseSheet(content);
  if (!sheet) return { ok: false, error: `A sheet must be JSON like {"type":"${SHEET_TYPE}","rows":[["a","b"]]}` };
  return checkSheet(sheet);
}

/** What search indexes: the typed values (never formulas), tab-separated, one row per line. */
export function sheetText(rows: string[][]): string {
  return rows
    .map((r) => r.filter((v) => v.trim() && !isFormula(v)).join("\t"))
    .filter(Boolean)
    .join("\n");
}

/** sheetText for every tab. */
export function workbookText(wb: Workbook): string {
  return wb.sheets.map((t) => sheetText(t.rows)).filter(Boolean).join("\n");
}

/** What version history compares: every raw cell, formulas included, one row per line. */
export function sheetDiffText(rows: string[][]): string {
  return rows.map((r) => r.join("\t").replace(/\s+$/, "")).join("\n");
}

/** sheetDiffText for a workbook; with several tabs each starts with a "## name" line. */
export function workbookDiffText(wb: Workbook): string {
  if (wb.sheets.length === 1) return sheetDiffText(wb.sheets[0].rows);
  return wb.sheets.map((t) => `## ${t.name}\n${sheetDiffText(t.rows)}`).join("\n\n");
}

const cellMd = (s: string) => s.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\n/g, " ");

/**
 * A Markdown table of computed values, with column letters and row numbers so cells can be named
 * ("B3") when changing them. Used to show a sheet to Claude.
 */
export function renderSheet(sheet: Sheet, maxRows = 200): string {
  const values = evaluateSheet(sheet.rows);
  const width = sheet.rows[0]?.length ?? 0;
  const head = `| | ${Array.from({ length: width }, (_, c) => colName(c)).join(" | ")} |`;
  const rule = `|---|${Array.from({ length: width }, () => "---").join("|")}|`;
  const body = values.slice(0, maxRows).map((row, r) => `| ${r + 1} | ${row.map((v) => cellMd(displayValue(v))).join(" | ")} |`);
  const more = values.length > maxRows ? [`\n…and ${values.length - maxRows} more rows`] : [];
  return [head, rule, ...body].join("\n") + more.join("");
}

/** The formulas in a sheet, as "B5: =SUM(B2:B4)" lines (for Claude, next to the table). */
export function sheetFormulas(sheet: Sheet): string[] {
  const out: string[] = [];
  sheet.rows.forEach((row, r) => row.forEach((v, c) => { if (isFormula(v)) out.push(`${refName(r, c)}: ${v}`); }));
  return out;
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/**
 * A workbook for Claude: each tab's computed table, then its formulas. A lone "Sheet1" tab gets
 * no heading (it reads like a sheet from before tabs); otherwise each tab has a "### Tab n: name"
 * heading. The row budget is shared between tabs.
 */
export function renderWorkbook(wb: Workbook, maxRows = 200, maxFormulas = 100): string {
  const tabs = wb.sheets;
  const perTab = tabs.length === 1 ? maxRows : Math.max(20, Math.floor(maxRows / tabs.length));
  const blocks = tabs.map((tab, i) => {
    const size = `${plural(tab.rows.length, "row")} × ${plural(tab.rows[0]?.length ?? 0, "column")}`;
    const formulas = sheetFormulas(tab);
    const list = formulas.length
      ? `\n\nFormulas:\n${formulas.slice(0, maxFormulas).map((f) => `- ${f}`).join("\n")}` +
        (formulas.length > maxFormulas ? `\n…and ${formulas.length - maxFormulas} more` : "")
      : "";
    const body = `${size}${tab.header ? ", first row is the header" : ""}:\n\n${renderSheet(tab, perTab)}${list}`;
    return tabs.length === 1 && tab.name === DEFAULT_TAB_NAME ? body : `### Tab ${i + 1}: ${tab.name}\n\n${body}`;
  });
  return blocks.join("\n\n");
}

/** Computed values as plain text lines (OG images, meta descriptions). */
export function sheetPreviewLines(sheet: Sheet, maxRows: number, maxCols: number): string[] {
  const values = evaluateSheet(sheet.rows.slice(0, maxRows));
  return values.map((row) => row.slice(0, maxCols).map((v) => displayValue(v)).join("  ·  ").trim());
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
