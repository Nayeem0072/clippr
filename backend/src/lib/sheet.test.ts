import { describe, it, expect } from "bun:test";
import {
  MAX_SHEET_BYTES, MAX_SHEET_CELL_LENGTH, MAX_SHEET_TABS, SHEET_MAX_COLS, SHEET_MAX_ROWS, applyCellChanges, findTab, normalizeRows,
  parseSheet, renderSheet, renderWorkbook, serializeSheet, sheetDiffText, sheetFormulas, sheetText, tabNameError, validateSheet,
  workbookDiffText, workbookOf,
} from "./sheet.js";

const make = (rows: unknown, header = true) => JSON.stringify({ type: "clippr-sheet", version: 1, header, rows });

describe("sheet content", () => {
  it("normalises: trims trailing blanks, pads rows, keeps at least one cell", () => {
    expect(normalizeRows([["a", "", ""], ["b", "c"], ["", ""], []])).toEqual([["a", ""], ["b", "c"]]);
    expect(normalizeRows([])).toEqual([[""]]);
    expect(normalizeRows([[1, null, true]])).toEqual([["1", "", "true"]]);
    expect(normalizeRows([["a\r\nb"]])).toEqual([["a\nb"]]);
    expect(normalizeRows([[{}]])).toBeNull();
    expect(normalizeRows(["ab"])).toBeNull();
  });

  it("validates and returns the stored form", () => {
    const r = validateSheet(make([["Name", "Qty", ""], ["Bolts", 4, ""]]));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.content).toBe(serializeSheet(workbookOf({ header: true, rows: [["Name", "Qty"], ["Bolts", "4"]] })));
    expect(r.text).toBe("Name\tQty\nBolts\t4");
  });

  it("rejects things that aren't sheets or are too big", () => {
    for (const bad of ["", "not json", "[]", JSON.stringify({ rows: [["a"]] }), make("nope"), make([[{ a: 1 }]])]) {
      expect(validateSheet(bad).ok).toBe(false);
    }
    expect(validateSheet(make([["x".repeat(MAX_SHEET_CELL_LENGTH + 1)]])).ok).toBe(false);
    expect(validateSheet(make([Array.from({ length: SHEET_MAX_COLS + 1 }, () => "x")])).ok).toBe(false);
    expect(validateSheet(make(Array.from({ length: SHEET_MAX_ROWS + 1 }, () => ["x"]))).ok).toBe(false);
  });

  it("indexes typed values only, never formulas", () => {
    expect(sheetText([["a", "=SUM(B1:B2)"], ["", ""], ["c", "d"]])).toBe("a\nc\td");
  });

  it("diffs raw cells row by row", () => {
    expect(sheetDiffText([["a", "=1+1"], ["", ""]])).toBe("a\t=1+1\n");
  });

  it("renders a computed table with cell names, and lists formulas", () => {
    const sheet = { header: true, rows: [["Item", "Cost"], ["Rent", "1200"], ["a|b", "=B2*2"]] };
    const t = renderSheet(sheet);
    expect(t.split("\n")[0]).toBe("| | A | B |");
    expect(t).toContain("| 3 | a\\|b | 2400 |");
    expect(sheetFormulas(sheet)).toEqual(["B3: =B2*2"]);
  });

  it("applies cell changes, growing the grid", () => {
    expect(applyCellChanges([["a"]], [{ row: 1, col: 2, value: "z" }])).toEqual([["a"], ["", "", "z"]]);
  });
});

const v2 = (sheets: unknown[]) => JSON.stringify({ type: "clippr-sheet", version: 2, sheets });

describe("sheet tabs", () => {
  it("reads a v1 sheet as one tab called Sheet1, and writes that back as v1", () => {
    const content = make([["a"]]);
    const wb = parseSheet(content)!;
    expect(wb.sheets).toEqual([{ name: "Sheet1", header: true, rows: [["a"]] }]);
    const r = validateSheet(content);
    expect(r.ok && r.content).toBe(content);
  });

  it("round-trips several tabs as v2, normalising each grid", () => {
    const r = validateSheet(v2([{ name: " Budget ", header: true, rows: [["a", ""], ["", ""]] }, { name: "Notes", rows: [["=1+1"]] }]));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(JSON.parse(r.content)).toEqual({
      type: "clippr-sheet",
      version: 2,
      sheets: [{ name: "Budget", header: true, rows: [["a"]] }, { name: "Notes", header: false, rows: [["=1+1"]] }],
    });
    expect(r.text).toBe("a");
    // One tab with another name keeps its name, so it stays v2.
    const one = validateSheet(v2([{ name: "Budget", rows: [["a"]] }]));
    expect(one.ok && JSON.parse(one.content).version).toBe(2);
  });

  it("names unnamed tabs and checks tab names and counts", () => {
    expect(parseSheet(v2([{ rows: [["a"]] }, { rows: [["b"]] }]))!.sheets.map((t) => t.name)).toEqual(["Sheet1", "Sheet2"]);
    expect(validateSheet(v2([{ name: "A", rows: [] }, { name: "a", rows: [] }])).ok).toBe(false);
    expect(validateSheet(v2([{ name: "A!B", rows: [] }])).ok).toBe(false);
    expect(validateSheet(v2([{ name: "x".repeat(41), rows: [] }])).ok).toBe(false);
    expect(validateSheet(v2([{ name: "  ", rows: [] }])).ok).toBe(false);
    expect(validateSheet(v2([])).ok).toBe(false);
    expect(validateSheet(v2([{ name: 5, rows: [] }])).ok).toBe(false);
    const many = Array.from({ length: MAX_SHEET_TABS + 1 }, (_, i) => ({ name: `T${i}`, rows: [["x"]] }));
    expect(validateSheet(v2(many)).ok).toBe(false);
    expect(validateSheet(v2(many.slice(0, MAX_SHEET_TABS))).ok).toBe(true);
    expect(tabNameError("Q1 budget")).toBeNull();
  });

  it("limits the size of the whole workbook, not each tab", () => {
    const big = Array.from({ length: 300 }, () => ["x".repeat(MAX_SHEET_CELL_LENGTH)]);
    expect(validateSheet(v2([{ name: "A", rows: big }])).ok).toBe(true);
    expect(validateSheet(v2([{ name: "A", rows: big }, { name: "B", rows: big }])).ok).toBe(false);
    expect(MAX_SHEET_BYTES).toBeLessThan(2 * 300 * MAX_SHEET_CELL_LENGTH);
  });

  it("finds tabs by name or 1-based number", () => {
    const wb = parseSheet(v2([{ name: "Budget", rows: [] }, { name: "Q2 plan", rows: [] }]))!;
    expect(findTab(wb, "budget")).toBe(0);
    expect(findTab(wb, " Q2 PLAN ")).toBe(1);
    expect(findTab(wb, 2)).toBe(1);
    expect(findTab(wb, "2")).toBe(1);
    expect(findTab(wb, 3)).toBe(-1);
    expect(findTab(wb, "nope")).toBe(-1);
  });

  it("diffs and renders each tab under its name", () => {
    const wb = parseSheet(v2([{ name: "A", rows: [["1"]] }, { name: "B", header: true, rows: [["x", "=1+1"]] }]))!;
    expect(workbookDiffText(wb)).toBe("## A\n1\n\n## B\nx\t=1+1");
    expect(workbookDiffText(workbookOf({ header: false, rows: [["1"]] }))).toBe("1");
    const out = renderWorkbook(wb);
    expect(out).toContain("### Tab 1: A");
    expect(out).toContain("### Tab 2: B");
    expect(out).toContain("| 1 | x | 2 |");
    expect(out).toContain("B1: =1+1");
    expect(renderWorkbook(workbookOf({ header: false, rows: [["1"]] }))).not.toContain("###");
  });
});
