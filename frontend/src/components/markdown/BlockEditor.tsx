import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { renderMarkdown } from "./MarkdownView";
import { PasteEmbed } from "./PasteEmbed";
import { EmbedPicker } from "./EmbedPicker";
import { blockEmbedSlug, MAX_EMBEDS, pasteUrl } from "../../lib/pasteEmbeds";
import {
  BLOCK_KINDS, BLOCK_START, blockKind, continuation, isEmptyListItem, isOpenFence, joinBlocks, splitBlocks,
  type BlockKind, type Piece,
} from "../../lib/markdownBlocks";
import { applyFormat, applyResult, type FormatAction } from "../../lib/markdownFormat";
import { moveItem } from "../../lib/planner";

interface Block extends Piece {
  id: number;
}

interface Props {
  value: string;
  onChange: (markdown: string) => void;
  /** Fill the parent's height and scroll inside (Mux panes). */
  fill?: boolean;
}

let nextId = 1;
const block = (raw = ""): Block => ({ id: nextId++, raw });
const toBlocks = (md: string): Block[] => {
  const pieces = splitBlocks(md);
  return pieces.length ? pieces.map((p) => ({ ...p, id: nextId++ })) : [block()];
};

const SHORTCUTS: Record<string, FormatAction> = { b: "bold", i: "italic", k: "link", e: "code" };

type MenuKind = BlockKind | "paste";

const MENU: { kind: MenuKind; label: string; hint: string }[] = [
  ...BLOCK_KINDS,
  { kind: "paste", label: "Paste", hint: "Embed another paste" },
];

function RenderedBlock({ raw, embed }: { raw: string; embed: string | null }) {
  const html = useMemo(() => (embed ? "" : renderMarkdown(raw)), [raw, embed]);
  if (embed) return <PasteEmbed slug={embed} readOnly />;
  return <div className="md-body md-block-view" dangerouslySetInnerHTML={{ __html: html }} />;
}

/**
 * Markdown edited as blocks, like Notion: each block shows rendered until clicked, then edits as
 * Markdown. Enter starts a new block (continuing a list), Backspace in an empty block removes it,
 * "/" in an empty block picks its kind, and the handle or Alt+↑/↓ moves it.
 */
export function BlockEditor({ value, onChange, fill }: Props) {
  const [blocks, setBlocks] = useState<Block[]>(() => toBlocks(value));
  const [current, setCurrent] = useState(value);
  if (value !== current) {
    setCurrent(value);
    setBlocks(toBlocks(value));
  }
  const [editingId, setEditingId] = useState<number | null>(null);
  const [caret, setCaret] = useState<{ id: number; anchor: number; head?: number } | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const [slashId, setSlashId] = useState<number | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [pickFor, setPickFor] = useState<number | null>(null);
  const menuId = useId();
  const areas = useRef(new Map<number, HTMLTextAreaElement>());
  const rows = useRef(new Map<number, HTMLDivElement>());
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const update = (next: Block[]) => {
    const md = joinBlocks(next.filter((b) => b.raw.trim() !== ""));
    setBlocks(next);
    setCurrent(md);
    onChangeRef.current(md);
  };
  const setRaw = (id: number, raw: string) => update(blocks.map((b) => (b.id === id ? { ...b, raw } : b)));
  /** Edits a block with the caret at `anchor` (-1 = the end). */
  const edit = (id: number, anchor = -1, head?: number) => {
    setEditingId(id);
    setCaret({ id, anchor, head });
  };

  useLayoutEffect(() => {
    if (editingId == null) return;
    const el = areas.current.get(editingId);
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [blocks, editingId]);

  useLayoutEffect(() => {
    if (!caret) return;
    const el = areas.current.get(caret.id);
    if (el) {
      const at = caret.anchor < 0 ? el.value.length : caret.anchor;
      el.focus();
      el.setSelectionRange(at, caret.head ?? at);
    }
    setCaret(null);
  }, [caret, blocks, editingId]);

  useEffect(() => {
    if (dragId == null) return;
    const onMove = (e: PointerEvent) => {
      const above = blocks.filter((x) => (rows.current.get(x.id)?.getBoundingClientRect().top ?? Infinity) <= e.clientY);
      const from = blocks.findIndex((x) => x.id === dragId);
      const to = Math.max(0, above.length - 1);
      if (from !== to) update(moveItem(blocks, from, to));
    };
    const end = () => setDragId(null);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }, [dragId, blocks]);

  const embedSlugs = useMemo(() => {
    const slugs = new Map<number, string>();
    for (const b of blocks) {
      if (slugs.size >= MAX_EMBEDS) break;
      const slug = blockEmbedSlug(b.raw, window.location.origin);
      if (slug) slugs.set(b.id, slug);
    }
    return slugs;
  }, [blocks]);

  const editing = blocks.find((b) => b.id === editingId);
  const slashQuery =
    editing && editing.id === slashId && /^\/[^\n]*$/.test(editing.raw) ? editing.raw.slice(1).trim().toLowerCase() : null;
  const slashOptions = slashQuery == null ? [] : MENU.filter((k) => k.label.toLowerCase().includes(slashQuery));
  const slashActive = Math.min(slashIndex, slashOptions.length - 1);

  const chooseKind = (id: number, kind: MenuKind) => {
    setSlashId(null);
    if (kind === "paste") {
      setRaw(id, "");
      setEditingId(null);
      setPickFor(id);
      return;
    }
    const raw = BLOCK_START[kind];
    if (kind === "divider") {
      const i = blocks.findIndex((b) => b.id === id);
      const next = block();
      const list = blocks.map((b) => (b.id === id ? { ...b, raw } : b));
      update([...list.slice(0, i + 1), next, ...list.slice(i + 1)]);
      return edit(next.id);
    }
    setRaw(id, raw);
    if (kind === "code") edit(id, 4);
    else if (kind === "table") edit(id, 2, 10);
    else edit(id);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>, i: number, b: Block) => {
    const ta = e.currentTarget;
    const { selectionStart: s, selectionEnd: end, value: raw } = ta;

    if (slashOptions.length && b.id === editingId) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : -1;
        setSlashIndex((slashIndex + step + slashOptions.length) % slashOptions.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        chooseKind(b.id, slashOptions[slashActive].kind);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setSlashId(null);
        return;
      }
    }

    const mod = e.metaKey || e.ctrlKey;
    if (mod && !e.shiftKey && !e.altKey && SHORTCUTS[e.key.toLowerCase()]) {
      e.preventDefault();
      const r = applyFormat(raw, s, end, SHORTCUTS[e.key.toLowerCase()]);
      setRaw(b.id, applyResult(raw, r));
      edit(b.id, r.anchor, r.head);
      return;
    }
    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      const to = e.key === "ArrowUp" ? i - 1 : i + 1;
      if (to < 0 || to >= blocks.length) return;
      update(moveItem(blocks, i, to));
      edit(b.id, s, end);
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !mod && !e.nativeEvent.isComposing) {
      const kind = blockKind(raw);
      const atEnd = s === raw.length;
      if (isOpenFence(raw) || ((kind === "code" || kind === "table") && !atEnd)) return;
      e.preventDefault();
      if (isEmptyListItem(raw)) {
        setRaw(b.id, "");
        edit(b.id, 0);
        return;
      }
      const prefix = continuation(raw);
      const next = block(prefix + raw.slice(end));
      const list = blocks.map((x) => (x.id === b.id ? { ...x, raw: raw.slice(0, s) } : x));
      update([...list.slice(0, i + 1), next, ...list.slice(i + 1)]);
      edit(next.id, prefix.length);
      return;
    }
    if (e.key === "Backspace" && raw === "" && blocks.length > 1) {
      e.preventDefault();
      update(blocks.filter((x) => x.id !== b.id));
      edit(blocks[i > 0 ? i - 1 : 1].id);
      return;
    }
    if (e.key === "ArrowUp" && s === end && !raw.slice(0, s).includes("\n") && i > 0) {
      e.preventDefault();
      edit(blocks[i - 1].id);
      return;
    }
    if (e.key === "ArrowDown" && s === end && !raw.slice(end).includes("\n") && i < blocks.length - 1) {
      e.preventDefault();
      edit(blocks[i + 1].id, 0);
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      ta.blur();
    }
  };

  const addBlock = () => {
    const last = blocks[blocks.length - 1];
    if (last && last.raw === "") return edit(last.id);
    const next = block();
    setBlocks([...blocks, next]);
    edit(next.id);
  };

  return (
    <div className={`md-doc md-blocks${fill ? " fill" : ""}`} data-testid="block-editor">
      {blocks.map((b, i) => (
        <div
          key={b.id}
          ref={(el) => {
            if (el) rows.current.set(b.id, el);
            else rows.current.delete(b.id);
          }}
          className={`md-block${dragId === b.id ? " dragging" : ""}${editingId === b.id ? " editing" : ""}`}
        >
          <span
            className="md-block-handle"
            data-testid="block-handle"
            title="Drag to move (or Alt+↑/↓)"
            aria-hidden="true"
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.preventDefault();
              setDragId(b.id);
            }}
          >
            <svg width="10" height="14" viewBox="0 0 10 14">
              {[3, 7, 11].map((y) => (
                <g key={y} fill="currentColor">
                  <circle cx="3" cy={y} r="1.2" />
                  <circle cx="7" cy={y} r="1.2" />
                </g>
              ))}
            </svg>
          </span>
          <div className="md-block-body">
            {editingId === b.id ? (
              <>
                <textarea
                  ref={(el) => {
                    if (el) areas.current.set(b.id, el);
                    else areas.current.delete(b.id);
                  }}
                  className="md-block-input"
                  value={b.raw}
                  rows={1}
                  spellCheck
                  placeholder={"Type / for blocks"}
                  aria-label={`Block ${i + 1}, Markdown`}
                  aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                  aria-controls={slashOptions.length ? menuId : undefined}
                  aria-activedescendant={slashOptions.length ? `${menuId}-${slashActive}` : undefined}
                  onChange={(e) => {
                    setSlashIndex(0);
                    if (b.raw === "" && e.target.value.startsWith("/")) setSlashId(b.id);
                    else if (!e.target.value.startsWith("/")) setSlashId(null);
                    setRaw(b.id, e.target.value);
                  }}
                  onKeyDown={(e) => onKeyDown(e, i, b)}
                  onBlur={() => setEditingId((cur) => (cur === b.id ? null : cur))}
                />
                {slashOptions.length > 0 && (
                  <div className="md-block-menu" id={menuId} role="listbox" aria-label="Turn into">
                    {slashOptions.map((k, j) => (
                      <div
                        key={k.kind}
                        id={`${menuId}-${j}`}
                        role="option"
                        aria-selected={j === slashActive}
                        className="md-block-menu-item"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => chooseKind(b.id, k.kind)}
                      >
                        <span>{k.label}</span>
                        <span className="md-block-menu-hint">{k.hint}</span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div
                className="md-block-show"
                role="button"
                tabIndex={0}
                aria-label={`Edit block ${i + 1}`}
                onClick={(e) => {
                  const target = e.target as HTMLElement;
                  if (target.closest("button")) return;
                  if (target.closest("a, input")) e.preventDefault();
                  edit(b.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    edit(b.id);
                  }
                }}
              >
                {b.raw.trim() ? <RenderedBlock raw={b.raw} embed={embedSlugs.get(b.id) ?? null} /> : <span className="md-block-empty">Type / for blocks</span>}
              </div>
            )}
          </div>
        </div>
      ))}
      <button type="button" className="md-block-add" onClick={addBlock}>+ Add block</button>
      <EmbedPicker
        open={pickFor != null}
        onCancel={() => {
          if (pickFor != null) edit(pickFor);
          setPickFor(null);
        }}
        onPick={(slug) => {
          if (pickFor != null) setRaw(pickFor, pasteUrl(slug, window.location.origin));
          setPickFor(null);
        }}
      />
    </div>
  );
}
