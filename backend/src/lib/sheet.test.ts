import { describe, it, expect } from "bun:test";
import {
  MAX_SHEET_CELL_LENGTH, SHEET_MAX_COLS, SHEET_MAX_ROWS, applyCellChanges, normalizeRows, renderSheet, serializeSheet,
  sheetDiffText, sheetFormulas, sheetText, validateSheet,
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
    expect(r.content).toBe(serializeSheet({ header: true, rows: [["Name", "Qty"], ["Bolts", "4"]] }));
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
