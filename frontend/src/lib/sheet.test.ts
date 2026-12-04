import { describe, it, expect } from "bun:test";
import {
  EMPTY_SHEET, applyCellChanges, deleteCol, deleteRow, insertCol, insertRow, isSheetEmpty, parsePastedGrid, parseSheet,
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
});
