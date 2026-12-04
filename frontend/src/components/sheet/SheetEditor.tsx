import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { SheetGrid, type CellPos } from "./SheetGrid";
import {
  applyCellChanges, deleteCol, deleteRow, insertCol, insertRow, normalizeRows, parseSheet, serializeSheet, sortByColumn, type Sheet,
} from "../../lib/sheet";
import { colName } from "../../lib/sheetFormula";

interface Props {
  /** Read on mount only; remount (key) to load a different sheet. */
  value: string;
  onChange: (content: string) => void;
  /** CSS max-height of the grid's scrolling area. */
  maxHeight?: string;
}

const UNDO_LIMIT = 100;

/**
 * Editing a whole sheet (new/edit pages, Mux edit mode): the grid plus row/column tools, a
 * header-row switch, sorting and undo. Saving is the page's job; this reports the content.
 */
export function SheetEditor({ value, onChange, maxHeight = "min(62vh, 560px)" }: Props) {
  const [sheet, setSheet] = useState<Sheet>(() => parseSheet(value));
  const [sel, setSel] = useState<CellPos>({ row: 0, col: 0 });
  const past = useRef<Sheet[]>([]);
  const future = useRef<Sheet[]>([]);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const first = useRef(true);

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    onChangeRef.current(serializeSheet(sheet));
  }, [sheet]);

  function update(next: Sheet) {
    past.current = [...past.current.slice(-UNDO_LIMIT + 1), sheet];
    future.current = [];
    setSheet(next);
  }
  const setRows = (rows: string[][]) => update({ ...sheet, rows });

  function undo() {
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push(sheet);
    setSheet(prev);
  }
  function redo() {
    const next = future.current.pop();
    if (!next) return;
    past.current.push(sheet);
    setSheet(next);
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    // Text inputs keep their own undo while typing in a cell.
    if ((e.target as HTMLElement).tagName === "INPUT") return;
    const mod = e.ctrlKey || e.metaKey;
    if (!mod) return;
    const k = e.key.toLowerCase();
    if (k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); redo(); }
  }

  const rows = normalizeRows(sheet.rows);
  const hasRow = sel.row < rows.length && rows.length > 1;
  const hasCol = sel.col < rows[0].length && rows[0].length > 1;
  const col = colName(sel.col);

  return (
    <div className="sheet-editor" onKeyDown={onKeyDown}>
      <div className="sheet-tools" role="toolbar" aria-label="Sheet tools">
        <div className="sheet-tools-group">
          <button type="button" className="sheet-tool" onClick={() => setRows(insertRow(sheet.rows, sel.row))} title="Insert a row above the selected cell">+ Row above</button>
          <button type="button" className="sheet-tool" onClick={() => setRows(insertRow(sheet.rows, sel.row + 1))} title="Insert a row below the selected cell">+ Row below</button>
          <button type="button" className="sheet-tool" disabled={!hasRow} onClick={() => setRows(deleteRow(sheet.rows, sel.row))}>Delete row {sel.row + 1}</button>
        </div>
        <div className="sheet-tools-group">
          <button type="button" className="sheet-tool" onClick={() => setRows(insertCol(sheet.rows, sel.col))} title="Insert a column left of the selected cell">+ Column left</button>
          <button type="button" className="sheet-tool" onClick={() => setRows(insertCol(sheet.rows, sel.col + 1))} title="Insert a column right of the selected cell">+ Column right</button>
          <button type="button" className="sheet-tool" disabled={!hasCol} onClick={() => setRows(deleteCol(sheet.rows, sel.col))}>Delete column {col}</button>
        </div>
        <div className="sheet-tools-group">
          <button type="button" className="sheet-tool" onClick={() => setRows(sortByColumn(sheet, sel.col, "asc"))} title={`Sort rows by column ${col}, A to Z`}>Sort {col} A→Z</button>
          <button type="button" className="sheet-tool" onClick={() => setRows(sortByColumn(sheet, sel.col, "desc"))} title={`Sort rows by column ${col}, Z to A`}>Z→A</button>
          <label className="sheet-tool sheet-tool-check">
            <input type="checkbox" checked={sheet.header} onChange={(e) => update({ ...sheet, header: e.target.checked })} />
            Header row
          </label>
        </div>
        <div className="sheet-tools-group">
          <button type="button" className="sheet-tool" onClick={undo} disabled={!past.current.length} title="Undo (⌘Z / Ctrl+Z)" aria-label="Undo">↶</button>
          <button type="button" className="sheet-tool" onClick={redo} disabled={!future.current.length} title="Redo (⌘⇧Z / Ctrl+Y)" aria-label="Redo">↷</button>
        </div>
      </div>
      <SheetGrid
        rows={sheet.rows}
        header={sheet.header}
        editable
        onCommit={(changes) => setRows(applyCellChanges(sheet.rows, changes))}
        spareRows={1}
        spareCols={1}
        minRows={12}
        minCols={6}
        onSelect={setSel}
        maxHeight={maxHeight}
        label="Sheet editor"
      />
      <p className="sheet-hint">
        Type <code>=</code> for a formula: <code>=SUM(B2:B9)</code>, <code>=AVERAGE(…)</code>, <code>MIN</code>, <code>MAX</code>, <code>COUNT</code>, <code>ROUND</code>, <code>ABS</code>, or maths like <code>=B2*C2</code>. Paste cells straight from Excel or Google Sheets.
      </p>
    </div>
  );
}
