import { describe, it, expect } from "bun:test";
import {
  EMPTY_SHEET, applyCellChanges, formatStat, looksLikeHeader, parseCsv, selectionStats, deleteCol, deleteRow, insertCol, insertRow, isSheetEmpty, parsePastedGrid, parseSheet,
  serializeSheet, sheetCsv, sheetTsv, sortByColumn, addTab, deleteTab, moveTab, nextTabName, parseWorkbook, renameTab,
  serializeWorkbook, sheetCsvName, tabNameError, withTab, MAX_SHEET_TABS,
} from "./sheet";

const sheet = (rows: string[][], header = true) => serializeSheet({ header, rows });

describe("sheet", () => {
  it("round-trips and normalises", () => {
    const s = parseSheet(sheet([["a", "", ""], ["b", "c"], ["", ""]]));
    expect(s).toEqual({ name: "Sheet1", header: true, rows: [["a", ""], ["b", "c"]] });
    expect(parseSheet("nope")).toEqual({ name: "Sheet1", header: true, rows: [[""]] });
    expect(parseSheet(JSON.stringify({ type: "clippr-sheet", rows: [[1, null]] })).rows).toEqual([["1"]]);
  });

  it("knows when a sheet is empty", () => {
    expect(isSheetEmpty(EMPTY_SHEET)).toBe(true);
    expect(isSheetEmpty(sheet([["", " "]]))).toBe(true);
    expect(isSheetEmpty(sheet([["", "x"]]))).toBe(false);
  });

  it("reads cells pasted from a spreadsheet", () => {
    expect(parsePastedGrid("just text")).toBeNull();
    expect(parsePastedGrid("a\tb\r\nc\td\r\n")).toEqual([["a", "b"], ["c", "d"]]);
    expect(parsePastedGrid('"two\nlines"\t"say ""hi"""\nx')).toEqual([["two\nlines", 'say "hi"'], ["x"]]);
    expect(parsePastedGrid("one\ntwo")).toEqual([["one"], ["two"]]);
  });

  it("exports computed values as CSV and TSV", () => {
    const c = sheet([["Item", "Cost"], ["Rent, flat", "1200"], ["Total", "=SUM(B2:B2)"]]);
    expect(sheetCsv(c)).toBe('Item,Cost\r\n"Rent, flat",1200\r\nTotal,1200\r\n');
    expect(sheetTsv(c)).toBe("Item\tCost\nRent, flat\t1200\nTotal\t1200");
  });

  it("inserts and deletes rows and columns", () => {
    const rows = [["a", "b"], ["c", "d"]];
    expect(insertRow(rows, 1)).toEqual([["a", "b"], ["", ""], ["c", "d"]]);
    expect(deleteRow(rows, 0)).toEqual([["c", "d"]]);
    expect(insertCol(rows, 1)).toEqual([["a", "", "b"], ["c", "", "d"]]);
    expect(deleteCol(rows, 1)).toEqual([["a"], ["c"]]);
    expect(applyCellChanges(rows, [{ row: 2, col: 0, value: "e" }])).toEqual([["a", "b"], ["c", "d"], ["e"]]);
  });

  it("sorts by a column under the header, numbers as numbers, blanks last", () => {
    const s = { header: true, rows: [["Name", "Qty"], ["b", "10"], ["a", "9"], ["c", ""], ["d", "=1+1"]] };
    expect(sortByColumn(s, 1, "asc").map((r) => r[0])).toEqual(["Name", "d", "a", "b", "c"]);
    expect(sortByColumn(s, 1, "desc").map((r) => r[0])).toEqual(["Name", "b", "a", "d", "c"]);
    expect(sortByColumn({ ...s, header: false }, 0, "asc").map((r) => r[0])).toEqual(["a", "b", "c", "d", "Name"]);
  });

  it("imports CSV with commas, semicolons or tabs", () => {
    expect(parseCsv("a,b\n1,2\n").rows).toEqual([["a", "b"], ["1", "2"]]);
    expect(parseCsv("Name;Price\r\nBolts;2,5\r\n").rows).toEqual([["Name", "Price"], ["Bolts", "2,5"]]);
    expect(parseCsv("a\tb\n1\t2").rows).toEqual([["a", "b"], ["1", "2"]]);
  });

  it("handles quotes, newlines in cells, a BOM and ragged rows", () => {
    const csv = '\uFEFFItem,Note\n"Bolts, M4","say ""hi"""\n"two\nlines"\nlast,x,extra\n';
    expect(parseCsv(csv).rows).toEqual([
      ["Item", "Note", ""],
      ["Bolts, M4", 'say "hi"', ""],
      ["two\nlines", "", ""],
      ["last", "x", "extra"],
    ]);
    // A comma inside quotes on the first line doesn't make it look comma-separated.
    expect(parseCsv('"a,b";c\n1;2').rows).toEqual([["a,b", "c"], ["1", "2"]]);
  });

  it("clips files past the sheet limits and says so", () => {
    expect(parseCsv("a,b").truncated).toBe(false);
    const tall = parseCsv(Array.from({ length: 1005 }, (_, i) => `r${i}`).join("\n"));
    expect(tall.rows.length).toBe(1000);
    expect(tall.truncated).toBe(true);
    const wide = parseCsv(Array.from({ length: 60 }, (_, i) => `c${i}`).join(","));
    expect(wide.rows[0].length).toBe(52);
    expect(wide.truncated).toBe(true);
    expect(parseCsv("x".repeat(1200)).rows[0][0].length).toBe(1000);
    expect(parseCsv("").rows).toEqual([[""]]);
  });

  it("guesses a header row", () => {
    expect(looksLikeHeader([["Item", "Qty"], ["Bolts", "4"]])).toBe(true);
    expect(looksLikeHeader([["1", "2"], ["3", "4"]])).toBe(false);
    expect(looksLikeHeader([["a", "b"], ["c", "d"]])).toBe(false);
    expect(looksLikeHeader([["a"]])).toBe(false);
  });

  it("sums, averages and counts a selection like a spreadsheet's corner box", () => {
    const { evaluateSheet } = require("./sheetFormula") as typeof import("./sheetFormula");
    const v = evaluateSheet([
      ["Item", "Qty", "Note"],
      ["Bolts", "4", "x"],
      ["Nuts", "10", ""],
      ["Washers", "=B2*5", "=1/0"],
      ["", "0.1", ""],
    ]);
    // A column of numbers, a formula included.
    expect(selectionStats(v, 1, 1, 4, 1)).toEqual({ count: 4, numbers: 4, sum: 34.1, average: 8.525, min: 0.1, max: 20 });
    // The header's text counts as a cell but not as a number; errors are skipped in the maths.
    const mixed = selectionStats(v, 0, 1, 4, 2)!;
    expect([mixed.count, mixed.numbers, formatStat(mixed.sum)]).toEqual([8, 4, "34.1"]); // Qty, Note, x, #DIV/0! + 4 numbers
    // Text only: a count and nothing else.
    expect(selectionStats(v, 0, 0, 3, 0)).toEqual({ count: 4, numbers: 0, sum: 0, average: 0, min: 0, max: 0 });
    // One cell, or nothing but blanks: no bar.
    expect(selectionStats(v, 1, 1, 1, 1)).toBeNull();
    expect(selectionStats(v, 0, 3, 4, 4)).toBeNull(); // columns D:E, past the data
    // Running past the data into the spare rows and columns is fine.
    expect(selectionStats(v, 1, 1, 999, 51)!.numbers).toBe(4);
  });

  it("formats selection figures without float noise", () => {
    expect(formatStat(0.1 + 0.2)).toBe("0.3");
    expect(formatStat(34.1 / 4, 2)).toBe("8.53");
    expect(formatStat(12, 2)).toBe("12");
  });
});

const v2 = (sheets: unknown[]) => JSON.stringify({ type: "clippr-sheet", version: 2, sheets });

describe("sheet tabs", () => {
  it("reads v1 as one Sheet1 tab and writes a lone Sheet1 back as v1", () => {
    const one = sheet([["a"]]);
    expect(parseWorkbook(one).sheets.map((t) => t.name)).toEqual(["Sheet1"]);
    expect(serializeWorkbook(parseWorkbook(one))).toBe(one);
  });

  it("round-trips several tabs as v2", () => {
    const content = v2([{ name: "Budget", header: true, rows: [["a"]] }, { name: "Notes", header: false, rows: [["b"]] }]);
    expect(serializeWorkbook(parseWorkbook(content))).toBe(content);
    expect(JSON.parse(serializeWorkbook(parseWorkbook(v2([{ name: "Budget", rows: [["a"]] }])))).version).toBe(2);
  });

  it("fixes bad or duplicate names when reading, so a save is always valid", () => {
    const wb = parseWorkbook(v2([{ name: "A!", rows: [] }, { name: "a", rows: [] }, { rows: [] }, { name: "x".repeat(50), rows: [] }]));
    expect(wb.sheets.map((t) => t.name)).toEqual(["A", "a (2)", "Sheet3", "x".repeat(40)]);
    expect(parseWorkbook(v2([])).sheets.map((t) => t.name)).toEqual(["Sheet1"]);
  });

  it("adds, renames, moves and deletes tabs", () => {
    let wb = parseWorkbook(sheet([["a"]]));
    wb = addTab(wb);
    expect(wb.sheets.map((t) => t.name)).toEqual(["Sheet1", "Sheet2"]);
    wb = renameTab(wb, 1, "  Notes ");
    expect(nextTabName(wb)).toBe("Sheet3");
    wb = addTab(wb);
    wb = moveTab(wb, 2, -1);
    expect(wb.sheets.map((t) => t.name)).toEqual(["Sheet1", "Sheet3", "Notes"]);
    expect(moveTab(wb, 0, -1)).toBe(wb);
    expect(moveTab(wb, 2, 1)).toBe(wb);
    wb = withTab(wb, 1, { rows: [["z"]] });
    expect(wb.sheets[1].rows).toEqual([["z"]]);
    wb = deleteTab(deleteTab(wb, 0), 0);
    expect(wb.sheets.map((t) => t.name)).toEqual(["Notes"]);
    expect(deleteTab(wb, 0)).toBe(wb);
    let full = wb;
    for (let i = 0; i < MAX_SHEET_TABS + 3; i++) full = addTab(full);
    expect(full.sheets.length).toBe(MAX_SHEET_TABS);
  });

  it("checks new tab names", () => {
    const wb = parseWorkbook(v2([{ name: "Budget", rows: [] }, { name: "Notes", rows: [] }]));
    expect(tabNameError(wb, "budget", 1)).not.toBeNull();
    expect(tabNameError(wb, "Budget", 0)).toBeNull();
    expect(tabNameError(wb, " ", 0)).not.toBeNull();
    expect(tabNameError(wb, "a!b", 0)).not.toBeNull();
    expect(tabNameError(wb, "x".repeat(41), 0)).not.toBeNull();
  });

  it("copies, downloads and checks emptiness per tab", () => {
    const content = v2([{ name: "A", rows: [[""]] }, { name: "B", rows: [["=1+1", "x"]] }]);
    expect(isSheetEmpty(content)).toBe(false);
    expect(isSheetEmpty(v2([{ name: "A", rows: [[""]] }, { name: "B", rows: [[" "]] }]))).toBe(true);
    expect(sheetTsv(content, 1)).toBe("2\tx");
    expect(sheetCsv(content, 1)).toBe("2,x\r\n");
    expect(sheetCsvName("Plan", content, 1)).toBe("Plan - B.csv");
    expect(sheetCsvName("Plan", sheet([["a"]]))).toBe("Plan.csv");
  });
});
