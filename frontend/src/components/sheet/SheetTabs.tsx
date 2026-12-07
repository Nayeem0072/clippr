import { useEffect, useRef, useState, type KeyboardEvent } from "react";

interface Props {
  names: string[];
  active: number;
  onSelect: (i: number) => void;
  /** Edit mode: add / rename / move / delete. Leave these out for a view that only switches tabs. */
  onAdd?: () => void;
  /** Returns an error to show (the name is kept for fixing), or null once renamed. */
  onRename?: (i: number, name: string) => string | null;
  onMove?: (i: number, dir: -1 | 1) => void;
  onDelete?: (i: number) => void;
  canAdd?: boolean;
}

/**
 * The tab bar under a sheet's grid, like a spreadsheet's sheet tabs. Arrow keys move between
 * tabs. In edit mode, + adds a tab, double-click renames one, and the active tab's ⋯ menu
 * renames, moves or deletes it.
 */
export function SheetTabs({ names, active, onSelect, onAdd, onRename, onMove, onDelete, canAdd = true }: Props) {
  const editable = !!onRename;
  const [renaming, setRenamingState] = useState<number | null>(null);
  // Read by blur, which can fire after Enter/Escape already ended the rename.
  const renamingRef = useRef<number | null>(null);
  const setRenaming = (i: number | null) => { renamingRef.current = i; setRenamingState(i); };
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Where the open ⋯ menu goes (fixed, above its button), or null when closed.
  const [menuAt, setMenuAt] = useState<{ left: number; bottom: number } | null>(null);
  const menu = menuAt !== null;
  const setMenu = (open: boolean) => { if (!open) setMenuAt(null); };
  const menuRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(false);
    };
    // The menu is position: fixed (so the tab bar's scrolling doesn't clip it): close it on scroll.
    const closeNow = () => setMenu(false);
    document.addEventListener("mousedown", close);
    window.addEventListener("scroll", closeNow, true);
    window.addEventListener("resize", closeNow);
    return () => {
      document.removeEventListener("mousedown", close);
      window.removeEventListener("scroll", closeNow, true);
      window.removeEventListener("resize", closeNow);
    };
  }, [menu]);

  // A tab added, moved or deleted: keep the active one in view.
  useEffect(() => {
    tabRefs.current[active]?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [active, names.length]);

  function startRename(i: number) {
    if (!editable) return;
    setMenu(false);
    onSelect(i);
    setRenaming(i);
    setDraft(names[i]);
    setError(null);
  }

  function commitRename(cancelOnError: boolean) {
    const i = renamingRef.current;
    if (i === null) return;
    if (draft.trim() === names[i]) {
      setRenaming(null);
      return;
    }
    const err = onRename!(i, draft);
    if (!err) setRenaming(null);
    else if (cancelOnError) setRenaming(null);
    else setError(err);
  }

  function onTabKey(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const go = (j: number) => {
      e.preventDefault();
      onSelect(j);
      tabRefs.current[j]?.focus();
    };
    if (e.key === "ArrowRight" && i < names.length - 1) go(i + 1);
    else if (e.key === "ArrowLeft" && i > 0) go(i - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(names.length - 1);
    else if (e.key === "F2" && editable) { e.preventDefault(); startRename(i); }
  }

  return (
    <div className="sheet-tabs">
      <div className="sheet-tabs-list" role="tablist" aria-label="Sheet tabs">
        {names.map((name, i) =>
          renaming === i ? (
            <span key={i} className="sheet-tab active sheet-tab-renaming">
              <input
                autoFocus
                className="sheet-tab-input"
                aria-label="Tab name"
                aria-invalid={!!error}
                value={draft}
                maxLength={60}
                size={Math.max(6, draft.length)}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => { setDraft(e.target.value); setError(null); }}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter") { e.preventDefault(); commitRename(false); }
                  else if (e.key === "Escape") { e.preventDefault(); setRenaming(null); }
                }}
                onBlur={() => commitRename(true)}
              />
              {error && <span className="sheet-tab-error" role="alert">{error}</span>}
            </span>
          ) : (
            <span key={i} className={`sheet-tab${i === active ? " active" : ""}`}>
              <button
                ref={(el) => { tabRefs.current[i] = el; }}
                type="button"
                role="tab"
                aria-selected={i === active}
                tabIndex={i === active ? 0 : -1}
                className="sheet-tab-name"
                onClick={() => onSelect(i)}
                onDoubleClick={() => startRename(i)}
                onKeyDown={(e) => onTabKey(e, i)}
                title={editable ? `${name} (double-click to rename)` : name}
              >
                {name}
              </button>
              {editable && i === active && (
                <div className="sheet-tab-menu-wrap" ref={menuRef}>
                  <button
                    type="button"
                    className="sheet-tab-more"
                    aria-label={`Tab ${name} options`}
                    aria-haspopup="menu"
                    aria-expanded={menu}
                    onClick={(e) => {
                      if (menu) return setMenu(false);
                      const r = e.currentTarget.getBoundingClientRect();
                      setMenuAt({ left: Math.max(8, Math.min(r.left, window.innerWidth - 160)), bottom: window.innerHeight - r.top + 6 });
                    }}
                  >
                    ⋯
                  </button>
                  {menu && (
                    <div
                      className="sheet-tab-menu"
                      role="menu"
                      style={{ left: menuAt!.left, bottom: menuAt!.bottom }}
                      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setMenu(false); } }}
                    >
                      <button type="button" role="menuitem" autoFocus onClick={() => startRename(i)}>Rename</button>
                      <button type="button" role="menuitem" disabled={i === 0} onClick={() => { setMenu(false); onMove?.(i, -1); }}>Move left</button>
                      <button type="button" role="menuitem" disabled={i === names.length - 1} onClick={() => { setMenu(false); onMove?.(i, 1); }}>Move right</button>
                      <button
                        type="button"
                        role="menuitem"
                        className="danger"
                        disabled={names.length <= 1}
                        title={names.length <= 1 ? "A sheet needs at least one tab" : undefined}
                        onClick={() => { setMenu(false); onDelete?.(i); }}
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </div>
              )}
            </span>
          )
        )}
      </div>
      {onAdd && (
        <button
          type="button"
          className="sheet-tab-add"
          onClick={onAdd}
          disabled={!canAdd}
          aria-label="Add a tab"
          title={canAdd ? "Add a tab" : "A sheet can have at most 20 tabs"}
        >
          +
        </button>
      )}
    </div>
  );
}
