// Formula evaluator for sheet pastes. Pure and dependency-free: the frontend keeps an identical
// copy (frontend/src/lib/sheetFormula.ts), and both test files share the same vectors, so a
// sheet shows the same numbers in the browser, in OG images and to Claude.
//
// A cell whose raw text starts with "=" is a formula. Supported:
//   numbers, "text", cell refs (A1, $B$2), ranges (A1:C3, only as function arguments),
//   + - * / ^, unary minus, parentheses, & (join text),
//   SUM AVERAGE MIN MAX COUNT ROUND ABS.
// Errors are values too and spread to every cell that uses them.

export const SHEET_MAX_ROWS = 1000;
export const SHEET_MAX_COLS = 52;

export type FormulaError = "#REF!" | "#DIV/0!" | "#NAME?" | "#VALUE!" | "#ERROR!" | "#CYCLE!";
export type CellValue = number | string | { error: FormulaError };

const NUMERIC = /^\s*[-+]?(\d+(\.\d*)?|\.\d+)(e[-+]?\d+)?\s*$/i;

export function isFormula(raw: string): boolean {
  return raw.startsWith("=") && raw.length > 1;
}

export function isError(v: unknown): v is { error: FormulaError } {
  return typeof v === "object" && v !== null && "error" in v;
}

/** A plain (non-formula) cell's value: a number when it looks like one, else its text. */
export function literalValue(raw: string): number | string {
  return NUMERIC.test(raw) ? Number(raw) : raw;
}

/** "A" → 0, "Z" → 25, "AA" → 26. */
export function colIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** 0 → "A", 26 → "AA". */
export function colName(index: number): string {
  let s = "";
  let n = index + 1;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

const REF = /^\$?([A-Za-z]{1,2})\$?([0-9]{1,5})$/;

/** "B3" → { row: 2, col: 1 } (0-based), or null if it isn't a cell reference. */
export function parseRef(ref: string): { row: number; col: number } | null {
  const m = REF.exec(ref.trim());
  if (!m) return null;
  const row = Number(m[2]) - 1;
  const col = colIndex(m[1]);
  if (row < 0) return null;
  return { row, col };
}

export function refName(row: number, col: number): string {
  return `${colName(col)}${row + 1}`;
}

// ── Tokenizer ───────────────────────────────────────────────────────────────

type Token =
  | { t: "num"; v: number }
  | { t: "str"; v: string }
  | { t: "id"; v: string }
  | { t: "op"; v: string };

function tokenize(src: string): Token[] | null {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === " " || ch === "\t" || ch === "\n") { i++; continue; }
    if (/[0-9.]/.test(ch)) {
      const m = /^(\d+(\.\d*)?|\.\d+)(e[-+]?\d+)?/i.exec(src.slice(i));
      if (!m) return null;
      out.push({ t: "num", v: Number(m[0]) });
      i += m[0].length;
      continue;
    }
    if (ch === '"') {
      let s = "";
      i++;
      for (;;) {
        if (i >= src.length) return null;
        if (src[i] === '"') {
          if (src[i + 1] === '"') { s += '"'; i += 2; continue; }
          i++;
          break;
        }
        s += src[i++];
      }
      out.push({ t: "str", v: s });
      continue;
    }
    if (/[A-Za-z$_]/.test(ch)) {
      const m = /^[A-Za-z$_][A-Za-z0-9$_.]*/.exec(src.slice(i))!;
      out.push({ t: "id", v: m[0] });
      i += m[0].length;
      continue;
    }
    if ("+-*/^()&,:;".includes(ch)) {
      out.push({ t: "op", v: ch === ";" ? "," : ch });
      i++;
      continue;
    }
    return null;
  }
  return out;
}

// ── Parser → AST ────────────────────────────────────────────────────────────

type Node =
  | { k: "num"; v: number }
  | { k: "str"; v: string }
  | { k: "ref"; row: number; col: number }
  | { k: "range"; r1: number; c1: number; r2: number; c2: number }
  | { k: "neg"; e: Node }
  | { k: "bin"; op: string; a: Node; b: Node }
  | { k: "call"; name: string; args: Node[] }
  | { k: "err"; e: FormulaError };

class ParseError extends Error {
  constructor(public code: FormulaError) { super(code); }
}

function parse(tokens: Token[]): Node {
  let pos = 0;
  const peek = () => tokens[pos];
  const isOp = (v: string) => peek()?.t === "op" && peek()!.v === v;
  const expect = (v: string) => {
    if (!isOp(v)) throw new ParseError("#ERROR!");
    pos++;
  };

  function concat(): Node {
    let a = add();
    while (isOp("&")) { pos++; a = { k: "bin", op: "&", a, b: add() }; }
    return a;
  }
  function add(): Node {
    let a = mul();
    while (isOp("+") || isOp("-")) { const op = tokens[pos++].v as string; a = { k: "bin", op, a, b: mul() }; }
    return a;
  }
  function mul(): Node {
    let a = pow();
    while (isOp("*") || isOp("/")) { const op = tokens[pos++].v as string; a = { k: "bin", op, a, b: pow() }; }
    return a;
  }
  function pow(): Node {
    let a = unary();
    while (isOp("^")) { pos++; a = { k: "bin", op: "^", a, b: unary() }; }
    return a;
  }
  function unary(): Node {
    if (isOp("-")) { pos++; return { k: "neg", e: unary() }; }
    if (isOp("+")) { pos++; return unary(); }
    return primary();
  }
  function primary(): Node {
    const tok = tokens[pos++];
    if (!tok) throw new ParseError("#ERROR!");
    if (tok.t === "num") return { k: "num", v: tok.v };
    if (tok.t === "str") return { k: "str", v: tok.v };
    if (tok.t === "op" && tok.v === "(") {
      const e = concat();
      expect(")");
      return e;
    }
    if (tok.t === "id") {
      if (isOp("(")) {
        pos++;
        const args: Node[] = [];
        if (!isOp(")")) {
          for (;;) {
            args.push(rangeOrExpr());
            if (isOp(",")) { pos++; continue; }
            break;
          }
        }
        expect(")");
        return { k: "call", name: tok.v.toUpperCase(), args };
      }
      const ref = parseRef(tok.v);
      if (ref) {
        if (isOp(":")) throw new ParseError("#VALUE!"); // a range outside a function
        return refNode(ref);
      }
      throw new ParseError("#NAME?");
    }
    throw new ParseError("#ERROR!");
  }
  function rangeOrExpr(): Node {
    const a = peek();
    const b = tokens[pos + 1];
    const c = tokens[pos + 2];
    if (a?.t === "id" && b?.t === "op" && b.v === ":" && c?.t === "id") {
      const r1 = parseRef(a.v);
      const r2 = parseRef(c.v);
      if (!r1 || !r2) throw new ParseError("#REF!");
      pos += 3;
      if (outOfBounds(r1) || outOfBounds(r2)) return { k: "err", e: "#REF!" };
      return {
        k: "range",
        r1: Math.min(r1.row, r2.row), c1: Math.min(r1.col, r2.col),
        r2: Math.max(r1.row, r2.row), c2: Math.max(r1.col, r2.col),
      };
    }
    return concat();
  }

  const node = concat();
  if (pos !== tokens.length) throw new ParseError("#ERROR!");
  return node;
}

function outOfBounds(r: { row: number; col: number }): boolean {
  return r.row >= SHEET_MAX_ROWS || r.col >= SHEET_MAX_COLS;
}

function refNode(r: { row: number; col: number }): Node {
  return outOfBounds(r) ? { k: "err", e: "#REF!" } : { k: "ref", row: r.row, col: r.col };
}

// ── Evaluation ──────────────────────────────────────────────────────────────

const CYCLE = Symbol("cycle");

/** Computes every cell of a sheet. Plain cells keep their literal value; "" stays "". */
export function evaluateSheet(rows: string[][]): CellValue[][] {
  const memo = new Map<number, CellValue | typeof CYCLE>();
  const key = (r: number, c: number) => r * SHEET_MAX_COLS + c;

  function cell(r: number, c: number): CellValue {
    const raw = rows[r]?.[c] ?? "";
    if (!isFormula(raw)) return literalValue(raw);
    const k = key(r, c);
    const seen = memo.get(k);
    if (seen === CYCLE) return { error: "#CYCLE!" };
    if (seen !== undefined) return seen;
    memo.set(k, CYCLE);
    const v = evalFormula(raw.slice(1), cell);
    memo.set(k, v);
    return v;
  }

  return rows.map((row, r) => row.map((_, c) => cell(r, c)));
}

/** Evaluates one formula (without its leading "=") against a cell lookup. */
export function evalFormula(src: string, cell: (r: number, c: number) => CellValue): CellValue {
  const tokens = tokenize(src);
  if (!tokens || tokens.length === 0) return { error: "#ERROR!" };
  let ast: Node;
  try {
    ast = parse(tokens);
  } catch (e) {
    return { error: e instanceof ParseError ? e.code : "#ERROR!" };
  }
  const v = evalNode(ast, cell);
  if (Array.isArray(v)) return { error: "#VALUE!" };
  if (v === "" && ast.k === "ref") return 0; // =Z99 on an empty cell shows 0, as in other spreadsheets
  if (typeof v === "number" && !Number.isFinite(v)) return { error: "#DIV/0!" };
  return v;
}

function toNumber(v: CellValue): number | { error: FormulaError } {
  if (isError(v)) return v;
  if (typeof v === "number") return v;
  if (v === "") return 0;
  return NUMERIC.test(v) ? Number(v) : { error: "#VALUE!" };
}

function toText(v: number | string): string {
  return typeof v === "number" ? formatNumber(v) : v;
}

function evalNode(n: Node, cell: (r: number, c: number) => CellValue): CellValue | CellValue[] {
  switch (n.k) {
    case "num": return n.v;
    case "str": return n.v;
    case "err": return { error: n.e };
    case "ref": return cell(n.row, n.col);
    case "range": {
      const out: CellValue[] = [];
      for (let r = n.r1; r <= n.r2; r++) for (let c = n.c1; c <= n.c2; c++) out.push(cell(r, c));
      return out;
    }
    case "neg": {
      const v = evalNode(n.e, cell);
      if (Array.isArray(v)) return { error: "#VALUE!" };
      const x = toNumber(v);
      return isError(x) ? x : -x;
    }
    case "bin": {
      const a = evalNode(n.a, cell);
      const b = evalNode(n.b, cell);
      if (Array.isArray(a) || Array.isArray(b)) return { error: "#VALUE!" };
      if (isError(a)) return a;
      if (isError(b)) return b;
      if (n.op === "&") return toText(a) + toText(b);
      const x = toNumber(a);
      const y = toNumber(b);
      if (isError(x)) return x;
      if (isError(y)) return y;
      switch (n.op) {
        case "+": return x + y;
        case "-": return x - y;
        case "*": return x * y;
        case "/": return y === 0 ? { error: "#DIV/0!" } : x / y;
        case "^": return Math.pow(x, y);
      }
      return { error: "#ERROR!" };
    }
    case "call": return callFn(n.name, n.args.map((a) => evalNode(a, cell)));
  }
}

/** Numbers in the arguments, the way SUM sees them: text and blanks in ranges are skipped. */
function numbersIn(args: (CellValue | CellValue[])[]): number[] | { error: FormulaError } {
  const out: number[] = [];
  for (const a of args) {
    if (Array.isArray(a)) {
      for (const v of a) {
        if (isError(v)) return v;
        if (typeof v === "number") out.push(v);
      }
    } else {
      if (isError(a)) return a;
      const x = toNumber(a);
      if (isError(x)) return x;
      out.push(x);
    }
  }
  return out;
}

function scalarArg(a: CellValue | CellValue[] | undefined): number | { error: FormulaError } {
  if (a === undefined || Array.isArray(a)) return { error: "#VALUE!" };
  return toNumber(a);
}

function callFn(name: string, args: (CellValue | CellValue[])[]): CellValue {
  switch (name) {
    case "SUM": case "AVERAGE": case "MIN": case "MAX": case "COUNT": {
      if (name === "COUNT") {
        let count = 0;
        for (const a of args) {
          for (const v of Array.isArray(a) ? a : [a]) if (typeof v === "number") count++;
        }
        return count;
      }
      const nums = numbersIn(args);
      if (isError(nums)) return nums;
      if (name === "SUM") return nums.reduce((s, x) => s + x, 0);
      if (name === "AVERAGE") return nums.length ? nums.reduce((s, x) => s + x, 0) / nums.length : { error: "#DIV/0!" };
      if (!nums.length) return 0;
      return name === "MIN" ? Math.min(...nums) : Math.max(...nums);
    }
    case "ROUND": {
      if (args.length < 1 || args.length > 2) return { error: "#VALUE!" };
      const x = scalarArg(args[0]);
      const d = args.length > 1 ? scalarArg(args[1]) : 0;
      if (isError(x)) return x;
      if (isError(d)) return d;
      const f = Math.pow(10, Math.trunc(d));
      return (Math.sign(x) * Math.round(Math.abs(x) * f + 1e-9)) / f;
    }
    case "ABS": {
      if (args.length !== 1) return { error: "#VALUE!" };
      const x = scalarArg(args[0]);
      return isError(x) ? x : Math.abs(x);
    }
  }
  return { error: "#NAME?" };
}

/** Numbers without float noise: 0.1 + 0.2 shows as 0.3. */
export function formatNumber(n: number): string {
  if (Number.isInteger(n)) return String(n);
  return String(Number(n.toPrecision(12)));
}

/** What a cell shows. */
export function displayValue(v: CellValue): string {
  if (isError(v)) return v.error;
  return typeof v === "number" ? formatNumber(v) : v;
}
