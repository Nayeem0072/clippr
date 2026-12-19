import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { docsApi, type Document } from "../../api/documents";
import { useLiveDoc } from "../../hooks/useLiveDoc";
import { useEditingHeartbeat } from "../../hooks/useEditingHeartbeat";
import { EditorsBadge } from "../document/EditorsBadge";
import { ApiError } from "../../api/client";
import { useAuth } from "../../hooks/useAuth";
import { DocViewer } from "../document/DocViewer";
import { CodeEditor } from "../ui/CodeEditor";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Spinner } from "../ui/Spinner";
import { useToast } from "../ui/Toast";
import type { SplitSide } from "../../lib/muxTree";
import { isDiagramDoc, LazyDiagramCanvas, type DiagramCanvasHandle } from "../diagram";
import { buildDiagramPayload } from "../../lib/diagramExport";
import { isChecklistDoc } from "../../lib/checklist";
import { ChecklistEditor } from "../checklist/ChecklistEditor";
import { ChecklistView } from "../checklist/ChecklistView";
import { isSheetDoc } from "../../lib/sheet";
import { SheetEditor } from "../sheet/SheetEditor";
import { SheetView } from "../sheet/SheetView";
import { PaneMenu } from "./PaneMenu";
import { isMarkdownDoc } from "../../lib/markdown";
import { MarkdownToolbar, markdownExtensions } from "../markdown/MarkdownToolbar";
import { BlockEditor } from "../markdown/BlockEditor";
import { MarkdownModeToggle, useMarkdownMode } from "../markdown/MarkdownModeToggle";
import type { ReactCodeMirrorRef } from "@uiw/react-codemirror";
import { seenDue } from "../../lib/focus";

type DocWithOwner = Document & { owner: { handle: string; display_name: string | null } };

interface MuxPaneProps {
  paneId: string;
  slug: string | null;
  focused: boolean;
  onFocus: () => void;
  onSplit: (side: SplitSide) => void;
  /** Which splits keep both halves above the minimum pane size. */
  canSplit: Record<SplitSide, boolean>;
  onClose: () => void;
  onAddHere: () => void;
  /** Create a new paste in this pane (shown when it's empty). */
  onNewHere: () => void;
  /** Open in Edit mode as soon as the paste loads (a paste just made with Mux's quick create). */
  startEditing?: boolean;
  onStartedEditing?: () => void;
  onDirtyChange: (paneId: string, dirty: boolean) => void;
}

/** One pane of the Mux panel: views a paste, and lets its owner (or a group member on a group paste) edit the content. */
export function MuxPane({
  paneId, slug, focused, onFocus, onSplit, canSplit, onClose, onAddHere, onNewHere, startEditing, onStartedEditing, onDirtyChange,
}: MuxPaneProps) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { toast } = useToast();

  // Editing state. `base` is the version the draft started from (for conflict detection).
  const [draft, setDraft] = useState<string | null>(null);
  const [base, setBase] = useState<{ content: string; updated_at: number } | null>(null);
  const [conflict, setConflict] = useState(false);
  const [sheetTab, setSheetTab] = useState(0);

  const { data, isLoading, error } = useQuery({
    queryKey: ["doc", slug],
    // A pane sitting in the layout isn't the user going back to the paste: load without counting a
    // view, and report one (reportSeen) only when they click, scroll, type or focus in the pane.
    queryFn: () => docsApi.get(slug!, { countView: false }),
    enabled: !!slug,
    refetchOnWindowFocus: false,
    staleTime: 60_000,
  });
  const doc = data?.doc;
  const isDiagram = isDiagramDoc(doc?.language);
  const isChecklist = isChecklistDoc(doc?.language);
  const isSheet = isSheetDoc(doc?.language);
  const diagramRef = useRef<DiagramCanvasHandle>(null);
  const mdEditorRef = useRef<ReactCodeMirrorRef>(null);
  const [mdMode, setMdMode] = useMarkdownMode();
  const isOwner = !!doc && !!user && doc.owner_id === user.id;
  const canEdit = !!doc && !!user && !!doc.can_edit;
  const editing = draft !== null;
  const dirty = editing && base !== null && draft !== base.content;

  // Keep the view fresh while not editing (while editing, the draft wins and a stale save gets
  // a 409); always show who else is editing, and announce ourselves while we are.
  const otherEditors = useLiveDoc(slug, doc?.updated_at, { enabled: !!doc, apply: !editing });
  useEditingHeartbeat(slug, editing);

  useEffect(() => {
    onDirtyChange(paneId, dirty);
  }, [paneId, dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(paneId, false), [paneId, onDirtyChange]);

  // If the pane is pointed at a different paste, drop any edit state.
  useEffect(() => {
    setDraft(null);
    setBase(null);
    setConflict(false);
  }, [slug]);

  const save = useMutation({
    mutationFn: async (opts: { force?: boolean }) => {
      const guard = opts.force || !base ? {} : { expected_updated_at: base.updated_at };
      if (isDiagram) {
        // Read the live canvas: the last strokes may not have reached `draft` yet.
        const json = diagramRef.current?.getJSON() ?? draft ?? "";
        return docsApi.update(slug!, { ...(await buildDiagramPayload(json)), ...guard });
      }
      return docsApi.update(slug!, { content: draft ?? "", ...guard });
    },
    onSuccess: (res) => {
      qc.setQueryData<{ doc: DocWithOwner }>(["doc", slug], (old) =>
        old ? { doc: { ...old.doc, ...res.doc } } : old
      );
      if (user?.handle) qc.invalidateQueries({ queryKey: ["profile", user.handle] });
      setDraft(null);
      setBase(null);
      setConflict(false);
      toast("Saved", "success");
    },
    onError: (e: unknown) => {
      if (e instanceof ApiError && e.status === 409) {
        setConflict(true);
        return;
      }
      toast(e instanceof Error ? e.message : "Could not save", "error");
    },
  });

  const startEdit = () => {
    if (!doc) return;
    setBase({ content: doc.content, updated_at: doc.updated_at });
    setDraft(doc.content);
    setConflict(false);
  };

  // A paste just created here opens straight into Edit mode (once).
  useEffect(() => {
    if (!startEditing || !doc || doc.slug !== slug) return;
    if (canEdit && draft === null) startEdit();
    onStartedEditing?.();
  }, [startEditing, doc, slug, canEdit]); // eslint-disable-line react-hooks/exhaustive-deps

  const cancelEdit = () => {
    if (dirty && !window.confirm("Discard unsaved changes to this paste?")) return;
    setDraft(null);
    setBase(null);
    setConflict(false);
  };

  const reloadAfterConflict = async () => {
    setDraft(null);
    setBase(null);
    setConflict(false);
    await qc.invalidateQueries({ queryKey: ["doc", slug] });
  };

  const requestClose = () => {
    if (dirty && !window.confirm("This pane has unsaved changes. Close it anyway?")) return;
    onClose();
  };

  // Cmd/Ctrl+S saves the focused pane only.
  const saveRef = useRef<() => void>(() => {});
  saveRef.current = () => {
    const pending = dirty || (isDiagram && editing && !!diagramRef.current && diagramRef.current.getJSON() !== base?.content);
    if (pending && !save.isPending && !conflict) save.mutate({});
  };
  useEffect(() => {
    if (!focused || !editing) return;
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveRef.current();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [focused, editing]);

  const iconBtn = (label: string, onClick: () => void, icon: React.ReactNode, disabledReason?: string) => (
    <button
      type="button"
      title={disabledReason ?? label}
      aria-label={label}
      disabled={!!disabledReason}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="mux-icon-btn"
    >
      {icon}
    </button>
  );

  const errStatus = error instanceof ApiError ? error.status : null;

  // At most one "seen" per pane per 30 minutes; the server folds repeats anyway. Reset when the pane
  // switches to another paste.
  const seenAt = useRef<{ slug: string; at: number } | null>(null);
  const reportSeen = () => {
    if (!slug || !doc) return;
    const now = Date.now();
    const last = seenAt.current?.slug === slug ? seenAt.current.at : null;
    if (!seenDue(last, now)) return;
    seenAt.current = { slug, at: now };
    docsApi.seen(slug).then(
      () => qc.invalidateQueries({ queryKey: ["focus"] }),
      () => { seenAt.current = null; } // try again on the next interaction
    );
  };

  return (
    <section
      className={`mux-pane ${focused ? "focused" : ""}`}
      onMouseDownCapture={() => { onFocus(); reportSeen(); }}
      onFocusCapture={() => { onFocus(); reportSeen(); }}
      onTouchStartCapture={reportSeen}
      onWheelCapture={reportSeen}
      aria-label={doc ? `Pane: ${doc.title || "Untitled"}` : "Empty pane"}
      data-testid="mux-pane"
      data-slug={slug ?? ""}
    >
      <header className="mux-pane-header">
        <div className="mux-pane-heading">
          {dirty && <span className="mux-dirty-dot" title="Unsaved changes" aria-label="Unsaved changes" />}
          <span className="mux-pane-title" title={doc?.title || slug || ""}>
            {slug ? doc?.title || (isLoading ? "Loading…" : "Untitled") : "Empty pane"}
          </span>
          {doc && (
            <span className="mux-pane-meta">
              @{doc.owner.handle}
            </span>
          )}
          {doc && <Badge>{doc.language}</Badge>}
          {doc && !canEdit && <span className="mux-pane-meta">read-only</span>}
          <EditorsBadge editors={otherEditors} also={editing} />
        </div>
        <div className="mux-pane-actions">
          {doc && canEdit && !editing && (
            <Button size="sm" variant="ghost" onClick={startEdit}>Edit</Button>
          )}
          {editing && (
            <>
              <Button size="sm" variant="ghost" onClick={cancelEdit}>Cancel</Button>
              <Button
                size="sm"
                onClick={() => save.mutate({})}
                loading={save.isPending}
                disabled={!dirty || conflict}
                title="Save (Ctrl/Cmd+S)"
              >
                Save
              </Button>
            </>
          )}
          {doc && <PaneMenu doc={doc} isOwner={isOwner} editing={editing} onDeleted={onClose} sheetTab={sheetTab} />}
          <span className="mux-desktop-only" style={{ display: "contents" }}>
            {iconBtn("Split left", () => onSplit("left"),
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><rect x="1.5" y="2.5" width="13" height="11" rx="2" stroke="currentColor" strokeWidth="1.4"/><path d="M8 2.5v11" stroke="currentColor" strokeWidth="1.4"/><path d="M1.5 4.5a2 2 0 012-2H8v11H3.5a2 2 0 01-2-2z" fill="currentColor" fillOpacity="0.35"/></svg>,
              canSplit.left ? undefined : "Pane is too narrow to split"
            )}
            {iconBtn("Split right", () => onSplit("right"),
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><rect x="1.5" y="2.5" width="13" height="11" rx="2" stroke="currentColor" strokeWidth="1.4"/><path d="M8 2.5v11" stroke="currentColor" strokeWidth="1.4"/><path d="M8 2.5h4.5a2 2 0 012 2v7a2 2 0 01-2 2H8z" fill="currentColor" fillOpacity="0.35"/></svg>,
              canSplit.right ? undefined : "Pane is too narrow to split"
            )}
            {iconBtn("Split down", () => onSplit("down"),
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><rect x="1.5" y="2.5" width="13" height="11" rx="2" stroke="currentColor" strokeWidth="1.4"/><path d="M1.5 8h13" stroke="currentColor" strokeWidth="1.4"/><path d="M1.5 8h13v3.5a2 2 0 01-2 2h-9a2 2 0 01-2-2z" fill="currentColor" fillOpacity="0.35"/></svg>,
              canSplit.down ? undefined : "Pane is too short to split"
            )}
          </span>
          {iconBtn("Close pane", requestClose,
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
          )}
        </div>
      </header>

      {conflict && (
        <div className="mux-conflict" role="alert">
          <span>This paste was changed elsewhere since you started editing.</span>
          <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <Button size="sm" variant="ghost" onClick={reloadAfterConflict}>Reload (discard mine)</Button>
            <Button size="sm" variant="danger" onClick={() => save.mutate({ force: true })} loading={save.isPending}>
              Overwrite
            </Button>
          </span>
        </div>
      )}

      <div className="mux-pane-body">
        {!slug && (
          <div className="mux-empty">
            <p style={{ margin: 0, color: "var(--color-ink-3)", fontSize: 13 }}>No paste in this pane</p>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "center" }}>
              <Button size="sm" onClick={onAddHere}>Add a paste</Button>
              <Button size="sm" variant="secondary" onClick={onNewHere}>New paste</Button>
            </div>
          </div>
        )}
        {slug && isLoading && (
          <div className="mux-empty"><Spinner /></div>
        )}
        {slug && !isLoading && !doc && (
          <div className="mux-empty">
            <p style={{ margin: 0, color: "var(--color-ink-2)", fontSize: 13, textAlign: "center" }}>
              {errStatus === 404 ? "This paste no longer exists." : errStatus === 403 ? "You don't have access to this paste." : "Couldn't open this paste."}
            </p>
            <Button size="sm" variant="ghost" onClick={onClose}>Remove pane</Button>
          </div>
        )}
        {doc && editing && isDiagram && (
          <LazyDiagramCanvas
            ref={diagramRef}
            key={`edit-${base?.updated_at}`}
            value={base?.content ?? doc.content}
            editable
            onChange={setDraft}
          />
        )}
        {doc && editing && isChecklist && (
          <div className="mux-checklist-edit">
            <ChecklistEditor key={`edit-${base?.updated_at}`} value={base?.content ?? doc.content} onChange={setDraft} />
          </div>
        )}
        {doc && editing && isSheet && (
          <div className="mux-sheet">
            <SheetEditor key={`edit-${base?.updated_at}`} value={base?.content ?? doc.content} onChange={setDraft} maxHeight="none" />
          </div>
        )}
        {doc && editing && isMarkdownDoc(doc.language) && (
          <div className="mux-md-edit">
            <div className="mux-md-bar">
              {mdMode === "normal" ? <MarkdownToolbar editor={mdEditorRef} compact /> : <span style={{ flex: 1 }} />}
              <MarkdownModeToggle mode={mdMode} onChange={setMdMode} />
            </div>
            {mdMode === "block" ? (
              <BlockEditor key={`edit-${base?.updated_at}`} value={draft ?? ""} onChange={setDraft} fill />
            ) : (
              <CodeEditor value={draft ?? ""} onChange={setDraft} language={doc.language} minHeight="100%" editorRef={mdEditorRef} extraExtensions={markdownExtensions} />
            )}
          </div>
        )}
        {doc && editing && !isDiagram && !isChecklist && !isSheet && !isMarkdownDoc(doc.language) && (
          <CodeEditor value={draft ?? ""} onChange={setDraft} language={doc.language} minHeight="100%" />
        )}
        {doc && !editing && isDiagram && (
          <LazyDiagramCanvas key={`view-${doc.updated_at}`} value={doc.content} editable={false} />
        )}
        {doc && !editing && isChecklist && (
          <ChecklistView slug={doc.slug} content={doc.content} canCheck={!!doc.can_check} />
        )}
        {doc && !editing && isSheet && (
          <div className="mux-sheet">
            <SheetView slug={doc.slug} content={doc.content} canEdit={canEdit} maxHeight="none" tab={sheetTab} onTabChange={setSheetTab} />
          </div>
        )}
        {doc && !editing && !isDiagram && !isChecklist && !isSheet && (
          <DocViewer html={doc.highlighted_html ?? ""} language={doc.language} content={doc.content} />
        )}
      </div>
    </section>
  );
}
