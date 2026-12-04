// Sheet pastes: `language = "sheet"`, `content` = JSON
//   { "type": "clippr-sheet", "version": 1, "header": true, "rows": [["Name", "Qty"], ["Bolts", "12"]] }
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

export interface Sheet {
  header: boolean;
  rows: string[][];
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

export function serializeSheet(sheet: Sheet): string {
  return JSON.stringify({ type: SHEET_TYPE, version: 1, header: sheet.header, rows: sheet.rows });
}

/** The sheet in `content`, or null if it isn't one. Doesn't normalise or check limits. */
export function parseSheet(content: string): Sheet | null {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const d = data as { type?: unknown; header?: unknown; rows?: unknown };
  if (d.type !== SHEET_TYPE) return null;
  const rows = normalizeRows(d.rows);
  if (!rows) return null;
  return { header: d.header === true, rows };
}

export type SheetResult =
  | { ok: true; sheet: Sheet; content: string; text: string }
  | { ok: false; error: string };

/** Checks the limits of an already-parsed sheet and returns its stored form. */
export function checkSheet(sheet: Sheet): SheetResult {
  const rows = normalizeRows(sheet.rows);
  if (!rows) return { ok: false, error: "Each sheet row must be a list of cells" };
  if (rows.length > SHEET_MAX_ROWS) return { ok: false, error: `A sheet can have at most ${SHEET_MAX_ROWS} rows` };
  if (rows[0].length > SHEET_MAX_COLS) return { ok: false, error: `A sheet can have at most ${SHEET_MAX_COLS} columns` };
  for (const row of rows) {
    for (const v of row) {
      if (v.length > MAX_SHEET_CELL_LENGTH) {
        return { ok: false, error: `Sheet cells can be at most ${MAX_SHEET_CELL_LENGTH} characters` };
      }
    }
  }
  const normal: Sheet = { header: sheet.header === true, rows };
  const content = serializeSheet(normal);
  if (byteLength(content) > MAX_SHEET_BYTES) return { ok: false, error: "Sheet is too large (max 500 KB)" };
  return { ok: true, sheet: normal, content, text: sheetText(rows) };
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

/** What version history compares: every raw cell, formulas included, one row per line. */
export function sheetDiffText(rows: string[][]): string {
  return rows.map((r) => r.join("\t").replace(/\s+$/, "")).join("\n");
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
