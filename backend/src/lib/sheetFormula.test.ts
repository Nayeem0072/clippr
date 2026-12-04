// The same vectors live in frontend/src/lib/sheetFormula.test.ts: both copies of the evaluator
// must agree, so a sheet shows the same numbers in the browser and to Claude.
import { describe, it, expect } from "bun:test";
import { colIndex, colName, displayValue, evaluateSheet, parseRef } from "./sheetFormula.js";

const grid = [
  ["Item", "Qty", "Price", "Total"],
  ["Bolts", "4", "2.5", "=B2*C2"],
  ["Nuts", "10", "0.1", "=B3*C3"],
  ["Washers", "", "0.2", "=B4*C4"],
  ["Sum", "=SUM(B2:B4)", "", "=SUM(D2:D4)"],
];

const VECTORS: [string, string][] = [
  ["=1+2*3", "7"],
  ["=(1+2)*3", "9"],
  ["=2^3^2", "64"],
  ["=-2+5", "3"],
  ["=0.1+0.2", "0.3"],
  ["=10/4", "2.5"],
  ["=1/0", "#DIV/0!"],
  ["=D2+D3", "11"],
  ["=B5", "14"],
  ["=D5", "11"],
  ["=SUM(B2:B4, 1)", "15"],
  ["=AVERAGE(B2:B4)", "7"],
  ["=MIN(C2:C4)", "0.1"],
  ["=MAX(C2:C4)", "2.5"],
  ["=COUNT(A1:D5)", "10"],
  ["=ROUND(2.345, 2)", "2.35"],
  ["=ROUND(-2.5)", "-3"],
  ["=ABS(-3)", "3"],
  ["=sum(b2:b3)", "14"],
  ["=$B$2*2", "8"],
  ['=A2&" x "&B2', "Bolts x 4"],
  ["=A2+1", "#VALUE!"],
  ["=B4+1", "1"],
  ["=AVERAGE(A1:A2)", "#DIV/0!"],
  ["=NOPE(1)", "#NAME?"],
  ["=foo", "#NAME?"],
  ["=1+", "#ERROR!"],
  ["=(1", "#ERROR!"],
  ["=B2:B3", "#VALUE!"],
  ["=ZZ1", "#REF!"],
  ["=SUM(A1:ZZ2)", "#REF!"],
  ['="a""b"', 'a"b'],
  ["=Z99", "0"],
];

function evalIn(formula: string): string {
  const rows = [...grid.map((r) => [...r]), [formula]];
  return displayValue(evaluateSheet(rows)[rows.length - 1][0]);
}

describe("sheet formulas", () => {
  for (const [f, want] of VECTORS) {
    it(`${f} → ${want}`, () => expect(evalIn(f)).toBe(want));
  }

  it("keeps plain cells as typed", () => {
    const v = evaluateSheet([["x", "12", "", "=", "1e3"]]);
    expect(v[0].map(displayValue)).toEqual(["x", "12", "", "=", "1000"]);
  });

  it("reports cycles instead of looping", () => {
    const v = evaluateSheet([["=B1", "=A1", "=C1", "=A1+1"]]);
    expect(v[0].map(displayValue)).toEqual(["#CYCLE!", "#CYCLE!", "#CYCLE!", "#CYCLE!"]);
  });

  it("spreads errors to cells that use them", () => {
    const v = evaluateSheet([["=1/0", "=A1+1", "=SUM(A1:A1)"]]);
    expect(v[0].map(displayValue)).toEqual(["#DIV/0!", "#DIV/0!", "#DIV/0!"]);
  });

  it("names columns and cells", () => {
    expect([0, 25, 26, 51].map(colName)).toEqual(["A", "Z", "AA", "AZ"]);
    expect(colIndex("AA")).toBe(26);
    expect(parseRef("b3")).toEqual({ row: 2, col: 1 });
    expect(parseRef("$C$10")).toEqual({ row: 9, col: 2 });
    expect(parseRef("A0")).toBeNull();
    expect(parseRef("3B")).toBeNull();
  });
});
