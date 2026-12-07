import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { docsApi, type Document } from "../../api/documents";
import { ApiError } from "../../api/client";
import { applyCellChanges, parseWorkbook, serializeWorkbook, withTab, type CellChange, type Workbook } from "../../lib/sheet";
import { useToast } from "../ui/Toast";
import { SheetGrid } from "./SheetGrid";
import { SheetTabs } from "./SheetTabs";

interface Props {
  slug: string;
  content: string;
  /** The viewer may change cells (owner, or a group member on a group paste). */
  canEdit: boolean;
  /** Called with the saved doc after each save, e.g. so a Mux pane can refresh its base. */
  onSaved?: (doc: Document) => void;
  maxHeight?: string;
  /** The tab showing (0-based), when the page wants to know it (copy / download that tab). */
  tab?: number;
  onTabChange?: (tab: number) => void;
}

type DocQuery = { doc: Document & Record<string, unknown> };

/**
 * A sheet in view mode. People who may edit change cells right here: each change saves at once
 * and only touches those cells (the server checks they still hold what we saw, else 409 and we
 * reload), so teammates editing different cells don't overwrite each other.
 */
export function SheetView({ slug, content, canEdit, onSaved, maxHeight = "min(70vh, 640px)", tab: tabProp, onTabChange }: Props) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [wb, setWb] = useState<Workbook>(() => parseWorkbook(content));
  const sheetRef = useRef(wb);
  sheetRef.current = wb;
  const [ownTab, setOwnTab] = useState(0);
  const rawTab = tabProp ?? ownTab;
  const tab = rawTab >= 0 && rawTab < wb.sheets.length ? rawTab : 0;
  const sheet = wb.sheets[tab];
  const selectTab = (i: number) => { setOwnTab(i); onTabChange?.(i); };
  const pending = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const [status, setStatus] = useState<"idle" | "saving" | "saved">("idle");

  // A newer version arrived (live refresh, a reload): show it unless our own saves are in flight.
  useEffect(() => {
    if (pending.current === 0) setWb(parseWorkbook(content));
  }, [content]);

  const setCache = (next: string, updated_at?: number) =>
    qc.setQueryData<DocQuery>(["doc", slug], (old) =>
      old ? { ...old, doc: { ...old.doc, content: next, ...(updated_at ? { updated_at } : {}) } } : old
    );

  function save(changes: CellChange[]) {
    const current = sheetRef.current;
    const t = current.sheets[tab];
    const withPrev = changes.map((ch) => ({ ...ch, prev: t.rows[ch.row]?.[ch.col] ?? "" }));
    const next = withTab(current, tab, { rows: applyCellChanges(t.rows, changes) });
    const where = { index: tab, name: t.name };
    sheetRef.current = next;
    setWb(next);
    setCache(serializeWorkbook(next));
    pending.current++;
    setStatus("saving");
    // One request at a time, in order, so each one's "prev" is what the server holds.
    queue.current = queue.current.then(async () => {
      try {
        const { doc } = await docsApi.cells(slug, withPrev, where);
        pending.current--;
        if (pending.current === 0) {
          setCache(doc.content, doc.updated_at);
          setStatus("saved");
        }
        onSaved?.(doc);
      } catch (e) {
        pending.current--;
        setStatus("idle");
        if (e instanceof ApiError && e.status === 409) {
          toast("This sheet changed elsewhere, so it was reloaded", "error");
        } else {
          toast(e instanceof Error ? e.message : "Couldn't save that change", "error");
        }
        await qc.invalidateQueries({ queryKey: ["doc", slug] });
      }
    });
  }

  const height = sheet.rows.length;
  const width = sheet.rows[0]?.length ?? 0;

  return (
    <div className="sheet-view" data-testid="sheet-view">
      <div className="sheet-view-meta" aria-live="polite">
        <span>
          {height} row{height === 1 ? "" : "s"} × {width} column{width === 1 ? "" : "s"}
        </span>
        {canEdit && (
          <span className="sheet-view-status">
            {status === "saving" ? "Saving…" : status === "saved" ? "Saved" : "Click a cell to edit; changes save as you go"}
          </span>
        )}
      </div>
      <SheetGrid
        key={tab}
        rows={sheet.rows}
        header={sheet.header}
        editable={canEdit}
        onCommit={save}
        spareRows={canEdit ? 1 : 0}
        spareCols={canEdit ? 1 : 0}
        maxHeight={maxHeight}
        label={wb.sheets.length > 1 ? `Sheet, tab ${sheet.name}` : undefined}
      />
      {wb.sheets.length > 1 && <SheetTabs names={wb.sheets.map((s) => s.name)} active={tab} onSelect={selectTab} />}
    </div>
  );
}
