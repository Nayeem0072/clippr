import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { SheetGrid, type CellPos } from "./SheetGrid";
import { SheetTabs } from "./SheetTabs";
import {
  MAX_SHEET_TABS, addTab, applyCellChanges, deleteCol, deleteRow, deleteTab, insertCol, insertRow, looksLikeHeader, moveTab,
  normalizeRows, parseCsv, parseWorkbook, renameTab, serializeWorkbook, sortByColumn, tabHasData, tabNameError, withTab,
  type Sheet, type Workbook,
} from "../../lib/sheet";
import { useToast } from "../ui/Toast";
import { colName } from "../../lib/sheetFormula";

interface Props {
  /** Read on mount only; remount (key) to load a different sheet. */
  value: string;
  onChange: (content: string) => void;
  /** CSS max-height of the grid's scrolling area. */
  maxHeight?: string;
}

const UNDO_LIMIT = 100;
const IMPORT_ACCEPT = ".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain";
const MAX_IMPORT_BYTES = 5_000_000;

const isImportable = (f: File) => /\.(csv|tsv|txt)$/i.test(f.name) || /^text\/(csv|tab-separated-values|plain)/.test(f.type);

/** A workbook and which tab is showing; undo brings both back. */
interface State {
  wb: Workbook;
  tab: number;
}

/**
 * Editing a whole sheet (new/edit pages, Mux edit mode): the grid plus row/column tools, a
 * header-row switch, sorting, tabs and undo. Tools act on the tab that's showing. Saving is the
 * page's job; this reports the content.
 */
export function SheetEditor({ value, onChange, maxHeight = "min(62vh, 560px)" }: Props) {
  const [state, setState] = useState<State>(() => ({ wb: parseWorkbook(value), tab: 0 }));
  const { wb } = state;
  const tab = Math.min(state.tab, wb.sheets.length - 1);
  const sheet = wb.sheets[tab];
  const [sel, setSel] = useState<CellPos>({ row: 0, col: 0 });
  const past = useRef<State[]>([]);
  const future = useRef<State[]>([]);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const first = useRef(true);
  const fileInput = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    onChangeRef.current(serializeWorkbook(wb));
  }, [wb]);

  /** An undoable change: the workbook, and optionally which tab shows afterwards. */
  function commit(nextWb: Workbook, nextTab = tab) {
    past.current = [...past.current.slice(-UNDO_LIMIT + 1), { wb, tab }];
    future.current = [];
    setState({ wb: nextWb, tab: nextTab });
  }
  /** Changes the tab that's showing. */
  const update = (next: Partial<Sheet>) => commit(withTab(wb, tab, next));
  const setRows = (rows: string[][]) => update({ rows });

  function undo() {
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push({ wb, tab });
    setState(prev);
  }
  function redo() {
    const next = future.current.pop();
    if (!next) return;
    past.current.push({ wb, tab });
    setState(next);
  }

  function showTab(i: number) {
    if (i === tab) return;
    setState((s) => ({ ...s, tab: i }));
    setSel({ row: 0, col: 0 });
  }
  function removeTab(i: number) {
    const t = wb.sheets[i];
    if (tabHasData(t) && !window.confirm(`Delete the tab "${t.name}" and its cells? You can undo it.`)) return;
    commit(deleteTab(wb, i), Math.max(0, i === tab ? i - 1 : i < tab ? tab - 1 : tab));
    setSel({ row: 0, col: 0 });
  }

  /** Replaces the sheet with a CSV/TSV file's cells. Undo brings the old sheet back. */
  async function importFile(file: File) {
    if (!isImportable(file)) {
      toast("Choose a .csv or .tsv file", "error");
      return;
    }
    if (file.size > MAX_IMPORT_BYTES) {
      toast("That file is too big to import (max 5 MB)", "error");
      return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch {
      toast("Couldn't read that file", "error");
      return;
    }
    const { rows: imported, truncated } = parseCsv(text);
    if (imported.every((r) => r.every((v) => !v.trim()))) {
      toast("That file has no cells to import", "error");
      return;
    }
    const hasData = sheet.rows.some((r) => r.some((v) => v.trim()));
    const what = wb.sheets.length > 1 ? `the tab "${sheet.name}"` : "this sheet";
    if (hasData && !window.confirm(`Replace ${what} with the cells in ${file.name}? You can undo it.`)) return;
    update({ header: looksLikeHeader(imported) || sheet.header, rows: imported });
    const w = imported[0].length;
    toast(
      `Imported ${imported.length} row${imported.length === 1 ? "" : "s"} × ${w} column${w === 1 ? "" : "s"}` +
        (truncated ? " (cut to the sheet's size limit)" : ""),
      truncated ? "error" : "success"
    );
  }

  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes("Files");
  function onDragOver(e: DragEvent<HTMLDivElement>) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (!dragging) setDragging(true);
  }
  function onDrop(e: DragEvent<HTMLDivElement>) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) void importFile(file);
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
    <div
      className={`sheet-editor${dragging ? " dragging" : ""}`}
      onKeyDown={onKeyDown}
      onDragOver={onDragOver}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={onDrop}
    >
      {dragging && <div className="sheet-drop" aria-hidden="true">Drop a CSV file to import it</div>}
      <div className="sheet-tools" role="toolbar" aria-label="Sheet tools">
        <div className="sheet-tools-group">
          <button type="button" className="sheet-tool" onClick={() => fileInput.current?.click()} title="Replace the sheet with a CSV or TSV file (or drop one here)">
            Import CSV
          </button>
          <input
            ref={fileInput}
            type="file"
            accept={IMPORT_ACCEPT}
            hidden
            data-testid="sheet-import"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = ""; // choosing the same file again still fires
              if (file) void importFile(file);
            }}
          />
        </div>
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
            <input type="checkbox" checked={sheet.header} onChange={(e) => update({ header: e.target.checked })} />
            Header row
          </label>
        </div>
        <div className="sheet-tools-group">
          <button type="button" className="sheet-tool" onClick={undo} disabled={!past.current.length} title="Undo (⌘Z / Ctrl+Z)" aria-label="Undo">↶</button>
          <button type="button" className="sheet-tool" onClick={redo} disabled={!future.current.length} title="Redo (⌘⇧Z / Ctrl+Y)" aria-label="Redo">↷</button>
        </div>
      </div>
      <SheetGrid
        key={tab}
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
        label={wb.sheets.length > 1 ? `Sheet editor, tab ${sheet.name}` : "Sheet editor"}
      />
      <SheetTabs
        names={wb.sheets.map((t) => t.name)}
        active={tab}
        onSelect={showTab}
        canAdd={wb.sheets.length < MAX_SHEET_TABS}
        onAdd={() => { commit(addTab(wb), wb.sheets.length); setSel({ row: 0, col: 0 }); }}
        onRename={(i, name) => {
          const err = tabNameError(wb, name, i);
          if (!err) commit(renameTab(wb, i, name), i);
          return err;
        }}
        onMove={(i, dir) => commit(moveTab(wb, i, dir), i + dir)}
        onDelete={removeTab}
      />
      <p className="sheet-hint">
        Type <code>=</code> for a formula: <code>=SUM(B2:B9)</code>, <code>=AVERAGE(…)</code>, <code>MIN</code>, <code>MAX</code>, <code>COUNT</code>, <code>ROUND</code>, <code>ABS</code>, or maths like <code>=B2*C2</code>. Paste cells straight from Excel or Google Sheets, or import a CSV file. Add tabs with <code>+</code> below the grid; formulas only use cells in their own tab.
      </p>
    </div>
  );
}
