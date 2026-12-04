import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { colName, displayValue, evaluateSheet, isError, refName, SHEET_MAX_COLS, SHEET_MAX_ROWS, type CellValue } from "../../lib/sheetFormula";
import { MAX_SHEET_CELL_LENGTH, formatStat, parsePastedGrid, selectionStats, toTsv, type CellChange } from "../../lib/sheet";
import { copyText } from "../../lib/clipboard";

export interface CellPos {
  row: number;
  col: number;
}

interface Props {
  rows: string[][];
  header: boolean;
  editable: boolean;
  /** Cells the user changed (typed, pasted, cleared). Only called with real changes. */
  onCommit?: (changes: CellChange[]) => void;
  /** Blank rows/columns shown past the data to type into (editable grids). */
  spareRows?: number;
  spareCols?: number;
  /** At least this many rows/columns are shown. */
  minRows?: number;
  minCols?: number;
  onSelect?: (cell: CellPos) => void;
  /** CSS max-height of the scrolling area. */
  maxHeight?: string;
  label?: string;
}

interface Editing {
  row: number;
  col: number;
  value: string;
  /** Started by typing over the cell: arrow keys then commit and move, like other spreadsheets. */
  typed: boolean;
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/**
 * A spreadsheet grid: column letters and row numbers, a formula bar, keyboard navigation
 * (arrows, Tab, Enter, Shift to select a range), typing to edit, F2 / double-click to edit in
 * place, Delete to clear, and copy / cut / paste of cell blocks to and from other spreadsheets.
 * Shows computed values; the formula bar shows what was typed. Used by SheetEditor and SheetView.
 */
export function SheetGrid({
  rows, header, editable, onCommit, spareRows = 0, spareCols = 0, minRows = 1, minCols = 1, onSelect, maxHeight, label = "Sheet",
}: Props) {
  const width = Math.max(0, ...rows.map((r) => r.length));
  const nRows = clamp(Math.max(rows.length + spareRows, minRows), 1, SHEET_MAX_ROWS);
  const nCols = clamp(Math.max(width + spareCols, minCols), 1, SHEET_MAX_COLS);
  const values = useMemo(() => evaluateSheet(rows), [rows]);

  const [focus, setFocus] = useState<CellPos>({ row: 0, col: 0 });
  const [anchor, setAnchor] = useState<CellPos>({ row: 0, col: 0 });
  const [editing, setEditing] = useState<Editing | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const cellInput = useRef<HTMLInputElement>(null);
  const dragging = useRef(false);
  const pointerType = useRef("mouse");
  const wasSelected = useRef(false);

  const raw = (r: number, c: number) => rows[r]?.[c] ?? "";
  const value = (r: number, c: number): CellValue => values[r]?.[c] ?? "";

  const top = Math.min(anchor.row, focus.row);
  const bottom = Math.max(anchor.row, focus.row);
  const left = Math.min(anchor.col, focus.col);
  const right = Math.max(anchor.col, focus.col);
  const inRange = (r: number, c: number) => r >= top && r <= bottom && c >= left && c <= right;

  // Keep the selection inside the grid when it shrinks (rows deleted, a reload).
  useEffect(() => {
    if (focus.row >= nRows || focus.col >= nCols) {
      const p = { row: Math.min(focus.row, nRows - 1), col: Math.min(focus.col, nCols - 1) };
      setFocus(p);
      setAnchor(p);
    }
  }, [nRows, nCols, focus.row, focus.col]);

  useEffect(() => onSelect?.(focus), [focus.row, focus.col]); // eslint-disable-line react-hooks/exhaustive-deps

  // Whole-row/column selections put the cursor on the far edge: don't scroll there.
  const skipScroll = useRef(false);
  useLayoutEffect(() => {
    if (skipScroll.current) {
      skipScroll.current = false;
      return;
    }
    gridRef.current
      ?.querySelector(`[data-cell="${focus.row}:${focus.col}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [focus.row, focus.col]);

  useEffect(() => {
    const up = () => { dragging.current = false; };
    window.addEventListener("mouseup", up);
    return () => window.removeEventListener("mouseup", up);
  }, []);

  function select(p: CellPos, extend = false) {
    const next = { row: clamp(p.row, 0, nRows - 1), col: clamp(p.col, 0, nCols - 1) };
    setFocus(next);
    if (!extend) setAnchor(next);
  }

  /** A click on a column letter selects the whole column (Shift extends across columns). */
  function selectColumns(c: number, extend: boolean) {
    if (editing) finishEdit();
    gridRef.current?.focus({ preventScroll: true });
    const from = extend ? anchor.col : c;
    skipScroll.current = true;
    setAnchor({ row: 0, col: from });
    setFocus({ row: nRows - 1, col: c });
  }

  /** A click on a row number selects the whole row (Shift extends across rows). */
  function selectRows(r: number, extend: boolean) {
    if (editing) finishEdit();
    gridRef.current?.focus({ preventScroll: true });
    const from = extend ? anchor.row : r;
    skipScroll.current = true;
    setAnchor({ row: from, col: 0 });
    setFocus({ row: r, col: nCols - 1 });
  }

  function commit(changes: CellChange[]) {
    const real = changes.filter((ch) => raw(ch.row, ch.col) !== ch.value);
    if (real.length && onCommit) onCommit(real);
  }

  function startEdit(initial?: string) {
    if (!editable) return;
    setAnchor(focus);
    setEditing({ row: focus.row, col: focus.col, value: initial ?? raw(focus.row, focus.col), typed: initial !== undefined });
  }

  function finishEdit(move?: { dr: number; dc: number }) {
    if (!editing) return;
    commit([{ row: editing.row, col: editing.col, value: editing.value.slice(0, MAX_SHEET_CELL_LENGTH) }]);
    setEditing(null);
    if (move) select({ row: editing.row + move.dr, col: editing.col + move.dc });
    gridRef.current?.focus({ preventScroll: true });
  }

  function cancelEdit() {
    setEditing(null);
    gridRef.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (editing && document.activeElement !== cellInput.current) {
      const el = cellInput.current;
      el?.focus({ preventScroll: true });
      if (el) el.setSelectionRange(el.value.length, el.value.length);
    }
  }, [editing?.row, editing?.col]); // eslint-disable-line react-hooks/exhaustive-deps

  function clearRange() {
    const changes: CellChange[] = [];
    for (let r = top; r <= bottom; r++) for (let c = left; c <= right; c++) changes.push({ row: r, col: c, value: "" });
    commit(changes);
  }

  function onGridKey(e: KeyboardEvent<HTMLDivElement>) {
    if (editing || e.target !== gridRef.current) return;
    const mod = e.ctrlKey || e.metaKey;
    const moves: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (moves[e.key]) {
      e.preventDefault();
      const [dr, dc] = moves[e.key];
      const far = mod ? (dr ? (dr < 0 ? -focus.row : nRows) : dc < 0 ? -focus.col : nCols) : 1;
      select({ row: focus.row + dr * Math.abs(far), col: focus.col + dc * Math.abs(far) }, e.shiftKey);
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      select({ row: focus.row, col: focus.col + (e.shiftKey ? -1 : 1) });
      return;
    }
    if (e.key === "Home") { e.preventDefault(); select({ row: mod ? 0 : focus.row, col: 0 }, e.shiftKey); return; }
    if (e.key === "End") { e.preventDefault(); select({ row: mod ? nRows - 1 : focus.row, col: nCols - 1 }, e.shiftKey); return; }
    if (mod && e.key.toLowerCase() === "a") { e.preventDefault(); setAnchor({ row: 0, col: 0 }); setFocus({ row: nRows - 1, col: nCols - 1 }); return; }
    if (!editable) return;
    if (e.key === "Enter" || e.key === "F2") { e.preventDefault(); startEdit(); return; }
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); clearRange(); return; }
    if (e.key.length === 1 && !mod && !e.altKey) {
      e.preventDefault();
      startEdit(e.key);
    }
  }

  function onCellKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") { e.preventDefault(); finishEdit({ dr: e.shiftKey ? -1 : 1, dc: 0 }); return; }
    if (e.key === "Tab") { e.preventDefault(); finishEdit({ dr: 0, dc: e.shiftKey ? -1 : 1 }); return; }
    if (e.key === "Escape") { e.preventDefault(); cancelEdit(); return; }
    if (editing?.typed) {
      const moves: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
      if (moves[e.key]) {
        e.preventDefault();
        finishEdit({ dr: moves[e.key][0], dc: moves[e.key][1] });
      }
    }
  }

  function rangeText(): string {
    const out: string[][] = [];
    for (let r = top; r <= bottom; r++) {
      const line: string[] = [];
      for (let c = left; c <= right; c++) line.push(displayValue(value(r, c)));
      out.push(line);
    }
    return toTsv(out);
  }

  function onCopy(e: ClipboardEvent<HTMLDivElement>) {
    if (editing) return;
    e.preventDefault();
    e.clipboardData.setData("text/plain", rangeText());
  }

  function onCut(e: ClipboardEvent<HTMLDivElement>) {
    if (editing) return;
    onCopy(e);
    if (editable) clearRange();
  }

  function onPaste(e: ClipboardEvent<HTMLDivElement>) {
    if (editing || !editable) return;
    const text = e.clipboardData.getData("text/plain");
    if (!text) return;
    e.preventDefault();
    const grid = parsePastedGrid(text);
    const changes: CellChange[] = [];
    if (!grid) {
      // One value into every selected cell.
      for (let r = top; r <= bottom; r++) for (let c = left; c <= right; c++) changes.push({ row: r, col: c, value: text.slice(0, MAX_SHEET_CELL_LENGTH) });
    } else {
      grid.forEach((line, i) =>
        line.forEach((v, j) => {
          const row = top + i;
          const col = left + j;
          if (row < SHEET_MAX_ROWS && col < SHEET_MAX_COLS) changes.push({ row, col, value: v });
        })
      );
      const lastRow = Math.min(top + grid.length - 1, SHEET_MAX_ROWS - 1);
      const lastCol = Math.min(left + Math.max(...grid.map((l) => l.length)) - 1, SHEET_MAX_COLS - 1);
      setAnchor({ row: top, col: left });
      setFocus({ row: lastRow, col: lastCol });
    }
    commit(changes);
  }

  const stats = useMemo(() => selectionStats(values, top, left, bottom, right), [values, top, left, bottom, right]);
  const [copiedStat, setCopiedStat] = useState<string | null>(null);
  const figures: { label: string; value: string }[] = !stats
    ? []
    : stats.numbers
      ? [
          { label: "Sum", value: formatStat(stats.sum) },
          { label: "Average", value: formatStat(stats.average, 2) },
          { label: "Min", value: formatStat(stats.min) },
          { label: "Max", value: formatStat(stats.max) },
          { label: "Count", value: String(stats.numbers) },
        ]
      : [{ label: "Count", value: String(stats.count) }];

  async function copyFigure(label: string, value: string) {
    try {
      await copyText(value);
      setCopiedStat(label);
      setTimeout(() => setCopiedStat((c) => (c === label ? null : c)), 1500);
    } catch {
      /* the figure is on screen anyway */
    }
  }

  const barValue = editing ? editing.value : raw(focus.row, focus.col);
  const rangeLabel = top === bottom && left === right ? refName(focus.row, focus.col) : `${refName(top, left)}:${refName(bottom, right)}`;

  return (
    <div className="sheet-grid">
      <div className="sheet-bar">
        <span className="sheet-bar-ref" aria-label="Selected cell">{rangeLabel}</span>
        <span className="sheet-bar-fx" aria-hidden="true">fx</span>
        <input
          className="sheet-bar-input"
          aria-label={`Contents of ${refName(focus.row, focus.col)}`}
          value={barValue}
          readOnly={!editable}
          placeholder={editable ? "Type a value or =SUM(B2:B9)" : ""}
          maxLength={MAX_SHEET_CELL_LENGTH}
          onFocus={() => { if (editable && !editing) startEdit(); }}
          onChange={(e) => editing && setEditing({ ...editing, value: e.target.value, typed: false })}
          onKeyDown={(e) => {
            if (!editing) return;
            if (e.key === "Enter") { e.preventDefault(); finishEdit({ dr: 1, dc: 0 }); }
            else if (e.key === "Tab") { e.preventDefault(); finishEdit({ dr: 0, dc: e.shiftKey ? -1 : 1 }); }
            else if (e.key === "Escape") { e.preventDefault(); cancelEdit(); }
          }}
          onBlur={(e) => {
            if (editing && e.relatedTarget !== cellInput.current) finishEdit();
          }}
        />
      </div>

      <div
        ref={gridRef}
        className="sheet-scroll"
        style={maxHeight ? { maxHeight } : undefined}
        tabIndex={0}
        role="grid"
        aria-label={label}
        aria-rowcount={nRows}
        aria-colcount={nCols}
        aria-readonly={!editable}
        onKeyDown={onGridKey}
        onCopy={onCopy}
        onCut={onCut}
        onPaste={onPaste}
      >
        <table className="sheet-table" style={{ width: `calc(var(--sheet-rowhead-w) + ${nCols} * var(--sheet-col-w))` }}>
          <colgroup>
            <col style={{ width: "var(--sheet-rowhead-w)" }} />
            {Array.from({ length: nCols }, (_, c) => <col key={c} style={{ width: "var(--sheet-col-w)" }} />)}
          </colgroup>
          <thead>
            <tr>
              <th className="sheet-corner" aria-hidden="true" />
              {Array.from({ length: nCols }, (_, c) => (
                <th
                  key={c}
                  scope="col"
                  className={`sheet-colhead${c >= left && c <= right ? " active" : ""}`}
                  title={`Select column ${colName(c)}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    selectColumns(c, e.shiftKey);
                  }}
                >
                  {colName(c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: nRows }, (_, r) => (
              <tr key={r} className={header && r === 0 ? "sheet-head-row" : undefined}>
                <th
                  scope="row"
                  className={`sheet-rowhead${r >= top && r <= bottom ? " active" : ""}`}
                  title={`Select row ${r + 1}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    selectRows(r, e.shiftKey);
                  }}
                >
                  {r + 1}
                </th>
                {Array.from({ length: nCols }, (_, c) => {
                  const v = value(r, c);
                  const isFocus = r === focus.row && c === focus.col;
                  const isEditing = editing && editing.row === r && editing.col === c;
                  const shown = displayValue(v);
                  const cls = [
                    "sheet-cell",
                    typeof v === "number" ? "num" : "",
                    isError(v) ? "err" : "",
                    inRange(r, c) ? "in-range" : "",
                    isFocus ? "focus" : "",
                    isEditing ? "editing" : "",
                  ].filter(Boolean).join(" ");
                  return (
                    <td
                      key={c}
                      role="gridcell"
                      data-cell={`${r}:${c}`}
                      className={cls}
                      aria-selected={inRange(r, c)}
                      title={shown.length > 14 ? shown : undefined}
                      onPointerDown={(e) => {
                        pointerType.current = e.pointerType;
                        wasSelected.current = isFocus && top === bottom && left === right;
                      }}
                      onMouseDown={(e) => {
                        if (isEditing) return;
                        if (editing) finishEdit();
                        e.preventDefault();
                        gridRef.current?.focus({ preventScroll: true });
                        select({ row: r, col: c }, e.shiftKey);
                        dragging.current = pointerType.current === "mouse";
                      }}
                      onMouseEnter={() => { if (dragging.current) setFocus({ row: r, col: c }); }}
                      onClick={() => {
                        // Touch: tap selects, a second tap on the same cell edits.
                        if (pointerType.current !== "mouse" && wasSelected.current && !editing) startEdit();
                      }}
                      onDoubleClick={() => { if (!editing) startEdit(); }}
                    >
                      {isEditing ? (
                        <input
                          ref={cellInput}
                          className="sheet-cell-input"
                          aria-label={`Edit ${refName(r, c)}`}
                          value={editing.value}
                          maxLength={MAX_SHEET_CELL_LENGTH}
                          onChange={(e) => setEditing({ ...editing, value: e.target.value })}
                          onKeyDown={onCellKey}
                          onBlur={(e) => {
                            if (!e.relatedTarget?.classList.contains("sheet-bar-input")) finishEdit();
                          }}
                          onPaste={(e) => {
                            // A block of cells pastes as cells, even mid-edit.
                            const grid = parsePastedGrid(e.clipboardData.getData("text/plain"));
                            if (grid && (grid.length > 1 || grid[0].length > 1)) {
                              e.preventDefault();
                              setEditing(null);
                              gridRef.current?.focus({ preventScroll: true });
                              commit(grid.flatMap((line, i) => line.map((v2, j) => ({ row: r + i, col: c + j, value: v2 })))
                                .filter((ch) => ch.row < SHEET_MAX_ROWS && ch.col < SHEET_MAX_COLS));
                            }
                          }}
                        />
                      ) : (
                        <span className="sheet-cell-text">{shown}</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {figures.length > 0 && (
        <div
          className="sheet-stats"
          role="status"
          aria-live="polite"
          aria-label={`Selection ${rangeLabel}: ${figures.map((f) => `${f.label} ${f.value}`).join(", ")}`}
        >
          {figures.map((f) => (
            <button
              key={f.label}
              type="button"
              className="sheet-stat"
              title={`Copy ${f.label.toLowerCase()}`}
              // Keep the grid's selection: don't move focus off it.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => copyFigure(f.label, f.value)}
            >
              <span className="sheet-stat-label">{f.label}</span>
              <span className="sheet-stat-value">{copiedStat === f.label ? "Copied" : f.value}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
