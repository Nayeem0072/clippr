import { describe, it, expect } from "bun:test";
import {
  EMPTY_SHEET, applyCellChanges, looksLikeHeader, parseCsv, deleteCol, deleteRow, insertCol, insertRow, isSheetEmpty, parsePastedGrid, parseSheet,
  serializeSheet, sheetCsv, sheetTsv, sortByColumn,
} from "./sheet";

const sheet = (rows: string[][], header = true) => serializeSheet({ header, rows });

describe("sheet", () => {
  it("round-trips and normalises", () => {
    const s = parseSheet(sheet([["a", "", ""], ["b", "c"], ["", ""]]));
    expect(s).toEqual({ header: true, rows: [["a", ""], ["b", "c"]] });
    expect(parseSheet("nope")).toEqual({ header: true, rows: [[""]] });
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
});
