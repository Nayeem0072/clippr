import { useState, useEffect } from "react";
import { useParams, useNavigate, Link, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { docsApi } from "../../api/documents";
import { savedApi } from "../../api/saved";
import { PinButton } from "../../components/focus/PinButton";
import { useAuth } from "../../hooks/useAuth";
import { useConnectClaudeTip, usePageTip } from "../../hooks/useTips";
import { DocViewer } from "../../components/document/DocViewer";
import { SendPanel } from "../../components/document/SendPanel";
import { Badge, PrivacyBadge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { DockButton, DockSep, IconDock } from "../../components/ui/IconDock";
import { FullscreenToggle } from "../../components/ui/FullscreenToggle";
import { useFullscreen } from "../../hooks/useFullscreen";
import { Modal } from "../../components/ui/Modal";
import { PageLoader } from "../../components/ui/Spinner";
import { useToast } from "../../components/ui/Toast";
import { formatDate, formatRelative } from "../../lib/utils";
import { isDiagramDoc, LazyDiagramCanvas } from "../../components/diagram";
import { downloadDiagramPng, downloadDiagramSvg } from "../../lib/diagramExport";
import { isChecklistDoc } from "../../lib/checklist";
import { isMarkdownDoc } from "../../lib/markdown";
import { ChecklistView } from "../../components/checklist/ChecklistView";
import { SheetView } from "../../components/sheet/SheetView";
import { isSheetDoc, sheetCsv, sheetCsvName, sheetTsv } from "../../lib/sheet";
import { saveBlob } from "../../lib/saveFile";
import { canPrintPdf, downloadMarkdownDocx, printMarkdownPdf } from "../../lib/markdownExport";
import { useTheme } from "../../hooks/useTheme";
import { FolderIcon, MoveToCollectionModal } from "../../components/collection";
import { copyText } from "../../lib/clipboard";
import { useLiveDoc } from "../../hooks/useLiveDoc";
import { EditorsBadge } from "../../components/document/EditorsBadge";
import { HistoryModal } from "../../components/document/HistoryModal";
import SecretLinkPanel from "../../components/document/SecretLinkPanel";
import { CommentsPanel } from "../../components/document/CommentsPanel";

export default function DocPage() {
  const { slug } = useParams<{ slug: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { toast } = useToast();
  const fs = useFullscreen();
  // A sheet's tab lives in ?tab= (0-based; none = the first), so a link can open a tab.
  const [params, setParams] = useSearchParams();
  const sheetTab = Math.max(0, Number.parseInt(params.get("tab") ?? "0", 10) || 0);
  const setSheetTab = (i: number) =>
    setParams((p) => { const n = new URLSearchParams(p); if (i > 0) n.set("tab", String(i)); else n.delete("tab"); return n; }, { replace: true });
  // ?link=1 opens the secret link panel: after creating a paste with a link, and from the bell.
  const linkOpen = params.get("link") === "1";
  const setLinkOpen = (on: boolean) =>
    setParams((p) => { const n = new URLSearchParams(p); if (on) n.set("link", "1"); else n.delete("link"); return n; }, { replace: true });
  const [sendOpen, setSendOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedContent, setCopiedContent] = useState(false);
  const [exporting, setExporting] = useState<"png" | "svg" | "pdf" | "docx" | null>(null);
  const { mode: theme } = useTheme();

  const { data, isLoading, error } = useQuery({
    queryKey: ["doc", slug],
    queryFn: () => docsApi.get(slug!),
  });
  const claudeTip = useConnectClaudeTip();
  const tipDoc = data?.doc;
  usePageTip([
    ...(tipDoc && isChecklistDoc(tipDoc.language) && tipDoc.can_check ? ["doc-check"] : []),
    ...(tipDoc && isSheetDoc(tipDoc.language) && tipDoc.can_edit ? ["doc-cells"] : []),
    ...(tipDoc && tipDoc.owner_id === user?.id && tipDoc.privacy === "private" ? ["doc-link"] : []),
    "doc-history",
    ...(tipDoc && tipDoc.owner_id !== user?.id ? ["doc-save"] : []),
    "doc-pin",
    "doc-fit",
    ...claudeTip,
  ], !!user && !!tipDoc);
  // Pick up edits made elsewhere (and see who's editing) without reloading.
  const editors = useLiveDoc(slug, data?.doc.updated_at, { enabled: !!data });

  const deleteDoc = useMutation({
    mutationFn: () => docsApi.delete(slug!),
    onSuccess: () => {
      qc.removeQueries({ queryKey: ["doc", slug] });
      if (user?.handle) qc.invalidateQueries({ queryKey: ["profile", user.handle] });
      navigate(`/${user?.handle ?? ""}`);
      toast("Paste deleted", "success");
    },
  });

  const isOwner = user?.id === data?.doc.owner_id;

  const { data: savedData } = useQuery({
    queryKey: ["saved-check", slug],
    queryFn: () => savedApi.checkSaved(slug!),
    enabled: !!user && !!data,
    staleTime: 30_000,
  });
  const isSaved = savedData?.is_saved ?? false;

  const saveDoc = useMutation({
    mutationFn: () => savedApi.save(slug!),
    onSuccess: () => {
      qc.setQueryData(["saved-check", slug], { is_saved: true });
      qc.invalidateQueries({ queryKey: ["saved"] });
      qc.invalidateQueries({ queryKey: ["library"] });
      toast("Paste saved", "success");
    },
    onError: (err: any) => toast(err.message ?? "Could not save", "error"),
  });

  const unsaveDoc = useMutation({
    mutationFn: () => savedApi.unsave(slug!),
    onSuccess: () => {
      qc.setQueryData(["saved-check", slug], { is_saved: false });
      qc.invalidateQueries({ queryKey: ["saved"] });
      qc.invalidateQueries({ queryKey: ["library"] });
      toast("Removed from saved", "success");
    },
  });

  // Opening a paste marks any sends and shares of it to you read (server side): update the Library badge and bell.
  const loadedId = data?.doc?.id;
  useEffect(() => {
    if (!loadedId || !user) return;
    qc.invalidateQueries({ queryKey: ["library-unread"] });
    qc.invalidateQueries({ queryKey: ["unread-count"] });
    qc.invalidateQueries({ queryKey: ["notifications"] });
  }, [loadedId, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (data?.doc) {
      document.title = `${data.doc.title || "Untitled"} — clippr`;
      return () => { document.title = "Clippr"; };
    }
  }, [data?.doc?.title]);

  if (isLoading) return <PageLoader />;
  if (error) return (
    <div className="text-center py-20">
      <p className="text-2xl font-display font-bold text-ink-2 mb-2">404</p>
      <p className="text-ink-3 text-sm">{(error as any).message}</p>
      <Link to="/" style={{ color: "var(--color-blue)", fontSize: 14, marginTop: 12, display: "inline-block", textDecoration: "none" }}>← Back home</Link>
    </div>
  );

  const { doc } = data!;
  const canLink = isOwner && doc.privacy === "private";

  const copyUrl = async () => {
    try {
      await copyText(window.location.href.replace(/[?&]link=1\b/, ""));
    } catch {
      toast("Couldn't copy to the clipboard", "error");
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const copyContent = async () => {
    try {
      // Sheets copy as cells (tab-separated values), which paste straight into a spreadsheet.
      await copyText(doc && isSheetDoc(doc.language) ? sheetTsv(doc.content, sheetTab) : doc?.content ?? "");
    } catch {
      toast("Couldn't copy to the clipboard", "error");
      return;
    }
    setCopiedContent(true);
    setTimeout(() => setCopiedContent(false), 2000);
  };

  const isDiagram = isDiagramDoc(doc.language);
  const isChecklist = isChecklistDoc(doc.language);
  const isSheet = isSheetDoc(doc.language);

  const downloadCsv = async () => {
    try {
      await saveBlob(new Blob([sheetCsv(doc.content, sheetTab)], { type: "text/csv;charset=utf-8" }), sheetCsvName(doc.title || doc.slug, doc.content, sheetTab));
    } catch {
      toast("Couldn't download this sheet", "error");
    }
  };

  const exportDiagram = async (kind: "png" | "svg") => {
    setExporting(kind);
    try {
      const fn = kind === "png" ? downloadDiagramPng : downloadDiagramSvg;
      await fn(doc.content, doc.title || doc.slug, theme === "dark");
    } catch {
      toast("Couldn't export this diagram", "error");
    } finally {
      setExporting(null);
    }
  };

  const isMarkdown = isMarkdownDoc(doc.language);

  const exportMarkdown = async (kind: "pdf" | "docx") => {
    setExporting(kind);
    try {
      if (kind === "pdf") await printMarkdownPdf(doc.content, doc.title || doc.slug);
      else await downloadMarkdownDocx(doc.content, doc.title || doc.slug);
    } catch {
      toast(kind === "pdf" ? "Couldn't open the print dialog" : "Couldn't export this paste", "error");
    } finally {
      setExporting(null);
    }
  };

  const icon = (d: React.ReactNode) => <svg width="15" height="15" viewBox="0 0 12 12" fill="none" aria-hidden="true">{d}</svg>;
  const downloadIcon = icon(<path d="M6 1.5v6M3.5 5L6 7.5 8.5 5M2 10h8" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round"/>);
  const checkIcon = icon(<path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>);

  return (
    <div className="page-col space-y-5">
      {/* Header */}
      <div className="flex items-start gap-4">
        <div className="flex-1 min-w-0">
          <h1 className="font-display text-2xl font-bold text-ink truncate">{doc.title}</h1>
          <div className="flex items-center gap-3 mt-1.5 flex-wrap">
            <Link to={`/${doc.owner.handle}`} style={{ fontSize: 13, color: "var(--color-ink-2)", textDecoration: "none", fontFamily: "monospace" }}>
              @{doc.owner.handle}
            </Link>
            <span className="text-ink-3/40 text-xs">·</span>
            <span className="text-[13px] text-ink-3" title={formatDate(doc.created_at)}>
              {formatRelative(doc.created_at)}
            </span>
            {doc.updated_at !== doc.created_at && (
              <>
                <span className="text-ink-3/40 text-xs">·</span>
                <span className="text-[13px] text-ink-3">edited {formatRelative(doc.updated_at)}</span>
              </>
            )}
            {doc.collection && (
              <>
                <span className="text-ink-3/40 text-xs">·</span>
                <Link
                  to={`/collections/${doc.collection.id}`}
                  style={{ fontSize: 13, color: "var(--color-ink-2)", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 5 }}
                >
                  <FolderIcon size={13} />
                  {doc.collection.name}
                </Link>
              </>
            )}
            <EditorsBadge editors={editors} />
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Badge>{doc.language}</Badge>
          <PrivacyBadge privacy={doc.privacy} />
        </div>
      </div>

      {/* Toolbar */}
      <div className="doc-actions">
        <IconDock label="Paste actions">
          <DockButton label={copied ? "Copied" : "Copy link"} onClick={copyUrl}>
            {copied ? checkIcon : icon(<path d="M5 7l2-2M4.5 5.5L3 7a1.8 1.8 0 002.5 2.5L7 8M7.5 6.5L9 5a1.8 1.8 0 00-2.5-2.5L5 4" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round"/>)}
          </DockButton>
          {!isDiagram && (
            <DockButton label={copiedContent ? "Copied" : "Copy content"} onClick={copyContent}>
              {copiedContent ? checkIcon : icon(<><rect x="1.5" y="3.5" width="6" height="7" rx="1.2" stroke="currentColor" strokeWidth="1.1"/><path d="M4 3.5V2.7A1.2 1.2 0 015.2 1.5h4.1a1.2 1.2 0 011.2 1.2v5a1.2 1.2 0 01-1.2 1.2h-1.8" stroke="currentColor" strokeWidth="1.1"/></>)}
            </DockButton>
          )}

          {(isDiagram || isMarkdown || isSheet) && <DockSep />}
          {isDiagram && (
            <>
              <DockButton label="Export PNG" text="PNG" onClick={() => exportDiagram("png")} loading={exporting === "png"}>{downloadIcon}</DockButton>
              <DockButton label="Export SVG" text="SVG" onClick={() => exportDiagram("svg")} loading={exporting === "svg"}>{downloadIcon}</DockButton>
            </>
          )}
          {isMarkdown && canPrintPdf() && (
            <DockButton label="Export PDF" text="PDF" onClick={() => exportMarkdown("pdf")} loading={exporting === "pdf"}>{downloadIcon}</DockButton>
          )}
          {isMarkdown && (
            <DockButton label="Export Word" text="DOCX" onClick={() => exportMarkdown("docx")} loading={exporting === "docx"}>{downloadIcon}</DockButton>
          )}
          {isSheet && (
            <DockButton label="Download CSV" text="CSV" onClick={downloadCsv}>{downloadIcon}</DockButton>
          )}

          <DockSep />
          {canLink && (
            <DockButton label="Secret link" active={!!doc.link} onClick={() => setLinkOpen(true)}>
              {icon(<><circle cx="4" cy="8" r="2.3" stroke="currentColor" strokeWidth="1.1"/><path d="M5.7 6.3L10 2M8 4l1.6 1.6" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round"/></>)}
            </DockButton>
          )}
          {user && doc.privacy !== "private" && (
            <DockButton label="Send" onClick={() => setSendOpen(true)}>
              {icon(<><path d="M10.5 1.5L1.5 5l3.5 1.5 1.5 3.5 4-8.5z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round"/><path d="M5 6.5l2.5-2.5" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round"/></>)}
            </DockButton>
          )}
          {user && (
            <DockButton
              label={isSaved ? "Saved" : "Save"}
              active={isSaved}
              aria-pressed={isSaved}
              loading={saveDoc.isPending || unsaveDoc.isPending}
              onClick={() => isSaved ? unsaveDoc.mutate() : saveDoc.mutate()}
            >
              <svg width="15" height="15" viewBox="0 0 12 12" fill={isSaved ? "currentColor" : "none"} aria-hidden="true"><path d="M2.5 1.5h7v9L6 8.2 2.5 10.5z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round"/></svg>
            </DockButton>
          )}
          {user && <PinButton slug={slug!} />}
          <DockButton label="History" onClick={() => setHistoryOpen(true)}>
            {icon(<path d="M1.5 6a4.5 4.5 0 101.3-3.2M1.5 1.5v2h2M6 3.5V6l1.6 1" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round"/>)}
          </DockButton>

          {isOwner && (
            <>
              <DockSep />
              <DockButton label={doc.collection ? "Move" : "Add to collection"} onClick={() => setMoveOpen(true)}>
                <FolderIcon size={15} />
              </DockButton>
              <DockButton label="Delete" danger onClick={() => setDeleteOpen(true)}>
                {icon(<path d="M1.5 3h9M4 3V2h4v1M3 3l.5 7.5h5L9 3" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round"/>)}
              </DockButton>
            </>
          )}
        </IconDock>

        {doc.can_edit && (
          <Link to={`/docs/${slug}/edit`} className="btn-orange btn-sm doc-actions-edit">
            <svg width="13" height="13" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M8 1.5l2.5 2.5-6.5 6.5H1.5V8L8 1.5z" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg>
            Edit
          </Link>
        )}
      </div>

      {/* Code viewer */}
      <div className={`doc-content${fs.full ? " is-full" : ""}`}>
        {/* Tab bar */}
        <div className="doc-content-bar">
          <div style={{ display: "flex", gap: 6 }}>
            <div style={{ width: 10, height: 10, borderRadius: "50%", background: "var(--color-border)" }} />
            <div style={{ width: 10, height: 10, borderRadius: "50%", background: "var(--color-border)" }} />
            <div style={{ width: 10, height: 10, borderRadius: "50%", background: "var(--color-border)" }} />
          </div>
          <span style={{ fontSize: 11, fontFamily: "monospace", color: "var(--color-ink-3)", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{doc.title}.{isDiagram ? "excalidraw" : isChecklist ? "todo" : isSheet ? "csv" : isMarkdownDoc(doc.language) ? "md" : doc.language}</span>
          <span style={{ flex: 1 }} />
          <FullscreenToggle full={fs.full} onToggle={fs.toggle} label="Fit screen" size="sm" />
        </div>

        {isDiagram ? (
          <LazyDiagramCanvas key={doc.updated_at} value={doc.content} editable={false} height={fs.full ? "100%" : "var(--diagram-view-h)"} />
        ) : isSheet ? (
          <div style={{ background: "var(--color-paste-bg)" }}>
            <SheetView slug={doc.slug} content={doc.content} canEdit={!!doc.can_edit} maxHeight={fs.full ? "none" : undefined} tab={sheetTab} onTabChange={setSheetTab} />
          </div>
        ) : isChecklist ? (
          <div style={{ background: "var(--color-paste-bg)" }}>
            <ChecklistView slug={doc.slug} content={doc.content} canCheck={!!doc.can_check} />
          </div>
        ) : doc.highlighted_html ? (
          <DocViewer html={doc.highlighted_html} language={doc.language} content={doc.content} />
        ) : (
          <pre style={{ background: "var(--color-paste-bg)", padding: "1.5rem", fontSize: 13, fontFamily: "JetBrains Mono, monospace", color: "var(--color-ink-2)", overflowX: "auto", lineHeight: 1.75, margin: 0 }}>
            {doc.content}
          </pre>
        )}
      </div>

      <CommentsPanel slug={doc.slug} canEdit={!!doc.can_edit} />

      <HistoryModal
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        slug={doc.slug}
        updatedAt={doc.updated_at}
        isDiagram={isDiagram}
        isSheet={isSheet}
      />

      {canLink && (
        <Modal open={linkOpen} onClose={() => setLinkOpen(false)} title="Secret link">
          <SecretLinkPanel slug={doc.slug} link={doc.link ?? null} />
        </Modal>
      )}

      {/* Send modal */}
      <Modal open={sendOpen} onClose={() => setSendOpen(false)} title="Send Paste">
        <SendPanel slug={slug!} privacy={doc.privacy} />
      </Modal>

{/* Delete confirmation */}
      {isOwner && (
        <MoveToCollectionModal
          open={moveOpen}
          onClose={() => setMoveOpen(false)}
          slug={doc.slug}
          privacy={doc.privacy}
          groupId={doc.group_id}
          currentId={doc.collection?.id ?? null}
        />
      )}

      <Modal open={deleteOpen} onClose={() => setDeleteOpen(false)} title="Delete paste?">
        <p className="text-[13px] text-ink-3 mb-5 leading-relaxed">
          <strong className="text-ink">"{doc.title}"</strong> will be permanently deleted. This cannot be undone.
        </p>
        <div className="flex gap-2 justify-end">
          <Button variant="ghost" size="sm" onClick={() => setDeleteOpen(false)}>Cancel</Button>
          <Button variant="danger" size="sm" loading={deleteDoc.isPending} onClick={() => deleteDoc.mutate()}>
            Delete
          </Button>
        </div>
      </Modal>
    </div>
  );
}
