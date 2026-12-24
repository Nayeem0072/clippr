import { useState, useEffect, useRef } from "react";
import { JumpBackIn } from "../../components/focus/JumpBackIn";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { docsApi } from "../../api/documents";
import { groupsApi } from "../../api/groups";
import { DocEditor, type EditorMode } from "../../components/document/DocEditor";
import { StickyEditorHeader } from "../../components/document/StickyEditorHeader";
import { EditorKindTabs } from "../../components/document/EditorKindTabs";
import { RecentPastes } from "../../components/document/RecentPastes";
import { DIAGRAM_LANGUAGE, isDiagramEmpty, type DiagramCanvasHandle } from "../../components/diagram";
import { buildDiagramPayload } from "../../lib/diagramExport";
import { CHECKLIST_LANGUAGE, isChecklistEmpty } from "../../lib/checklist";
import { MARKDOWN_LANGUAGE, isMarkdownDoc } from "../../lib/markdown";
import { EMPTY_SHEET, SHEET_LANGUAGE, isSheetEmpty } from "../../lib/sheet";
import { Button } from "../../components/ui/Button";
import { FullscreenToggle } from "../../components/ui/FullscreenToggle";
import { useFullscreen } from "../../hooks/useFullscreen";
import { useToast } from "../../components/ui/Toast";
import { useAuth } from "../../hooks/useAuth";
import { usePageTip } from "../../hooks/useTips";
import { editorTips } from "../../lib/tips";
import { DEFAULT_LINK_DAYS, LINK_PRIVACY, parseLinkDays } from "../../lib/secretLink";
import { getDefaultLanguage, getDefaultPrivacy, getDefaultGroupId } from "../../lib/pasteDefaults";

export default function NewDocPage() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const fs = useFullscreen();
  const qc = useQueryClient();
  const { user } = useAuth();

  // "New paste" in a collection opens /new?collection=<id>, plus &group=<id> for a group collection
  // (which only takes that group's group pastes).
  const [params] = useSearchParams();
  const startCollection = positiveInt(params.get("collection"));
  const startGroup = startCollection !== null ? positiveInt(params.get("group")) : null;

  // Markdown is its own mode now, not a code language; an old "markdown" default opens that mode.
  const savedLanguage = getDefaultLanguage();
  const [form, setForm] = useState({
    title: "",
    content: "",
    language: isMarkdownDoc(savedLanguage) ? "plaintext" : savedLanguage,
    privacy: startGroup !== null ? "group" : getDefaultPrivacy(),
    groupId: startGroup ?? getDefaultGroupId(),
  });
  const [linkDays, setLinkDays] = useState(DEFAULT_LINK_DAYS);
  const withLink = form.privacy === LINK_PRIVACY;
  const linkReady = !withLink || parseLinkDays(linkDays) !== null;
  const [collectionId, setCollectionId] = useState<number | null>(startCollection);

  // Text, Markdown, checklist, sheet and diagram drafts are kept separately, so switching modes never loses any.
  const [mode, setMode] = useState<EditorMode>(isMarkdownDoc(savedLanguage) ? "markdown" : "code");
  usePageTip(["kinds", ...editorTips(mode), "privacy", "command-palette"]);
  const [markdown, setMarkdown] = useState("");
  const [diagram, setDiagram] = useState<string | null>(null);
  const diagramRef = useRef<DiagramCanvasHandle>(null);
  const [checklist, setChecklist] = useState("");
  const [sheet, setSheet] = useState(EMPTY_SHEET);

  const hasContent =
    mode === "diagram" ? !isDiagramEmpty(diagram) : mode === "checklist"
        ? !isChecklistEmpty(checklist)
        : mode === "sheet"
          ? !isSheetEmpty(sheet)
        : mode === "markdown"
          ? !!markdown.trim()
          : !!form.content.trim();
  const canSave = hasContent && linkReady;

  const { data: groupsData } = useQuery({
    queryKey: ["my-groups"],
    queryFn: () => groupsApi.list(),
  });

  const create = useMutation({
    mutationFn: async () => {
      const common = {
        title: form.title || undefined,
        privacy: withLink ? "private" : form.privacy,
        link_days: withLink ? parseLinkDays(linkDays) ?? undefined : undefined,
        group_id: form.privacy === "group" ? form.groupId ?? undefined : undefined,
        collection_id: collectionId ?? undefined,
      };
      if (mode === "diagram") {
        const json = diagramRef.current?.getJSON() ?? diagram ?? "";
        if (isDiagramEmpty(json)) throw new Error("Draw something first");
        return docsApi.create({ ...common, language: DIAGRAM_LANGUAGE, ...(await buildDiagramPayload(json)) });
      }
      if (mode === "checklist") {
        if (isChecklistEmpty(checklist)) throw new Error("Add an item first");
        return docsApi.create({ ...common, language: CHECKLIST_LANGUAGE, content: checklist });
      }
      if (mode === "sheet") {
        if (isSheetEmpty(sheet)) throw new Error("Type something in a cell first");
        return docsApi.create({ ...common, language: SHEET_LANGUAGE, content: sheet });
      }
      if (mode === "markdown") {
        if (!markdown.trim()) throw new Error("Write something first");
        return docsApi.create({ ...common, language: MARKDOWN_LANGUAGE, content: markdown });
      }
      return docsApi.create({ ...common, content: form.content, language: form.language });
    },
    onSuccess: (data) => {
      if (user?.handle) qc.invalidateQueries({ queryKey: ["profile", user.handle] });
      if (collectionId !== null) {
        qc.invalidateQueries({ queryKey: ["collections"] });
        qc.invalidateQueries({ queryKey: ["collection", collectionId] });
      }
      qc.invalidateQueries({ queryKey: ["my-docs-recent"] });
      navigate(`/docs/${data.slug}${withLink ? "?link=1" : ""}`);
    },
    onError: (e: any) => toast(e.message, "error"),
  });

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        // The canvas may hold strokes its debounced onChange hasn't reported yet.
        const ready = mode === "diagram" ? linkReady && !(diagramRef.current?.isEmpty() ?? true) : canSave;
        if (ready && !create.isPending) create.mutate();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [canSave, linkReady, mode, create.isPending]);

  const switchMode = (m: EditorMode) => {
    // Keep the latest strokes when leaving the canvas.
    if (mode === "diagram" && diagramRef.current) setDiagram(diagramRef.current.getJSON());
    setMode(m);
  };

  return (
    <div className={`page-col editor-page${fs.full ? " is-full" : ""}`}>
      <StickyEditorHeader title="New paste" lead={<EditorKindTabs mode={mode} onChange={switchMode} />}>
        <FullscreenToggle full={fs.full} onToggle={fs.toggle} />
        <Button
          onClick={() => create.mutate()}
          loading={create.isPending}
          disabled={!canSave}
          title="Save (⌘S / Ctrl+S)"
        >
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">
            <path d="M2 6.5L5.5 10L11 3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
          <span>Save<span className="save-label-long"> paste</span></span>
          <kbd className="save-kbd" aria-hidden="true">⌘S</kbd>
        </Button>
      </StickyEditorHeader>

      <div className="pp-card editor-card">
        <DocEditor
          {...form}
          groupId={form.groupId}
          userGroups={groupsData?.groups ?? []}
          showSetDefault
          onChange={(f, v) => setForm((prev) => ({ ...prev, [f]: v }))}
          mode={mode}
          diagram={diagram}
          onDiagramChange={setDiagram}
          diagramRef={diagramRef}
          checklist={checklist}
          onChecklistChange={setChecklist}
          sheet={sheet}
          onSheetChange={setSheet}
          markdown={markdown}
          onMarkdownChange={setMarkdown}
          collectionId={collectionId}
          onCollectionChange={setCollectionId}
          linkDays={linkDays}
          onLinkDaysChange={setLinkDays}
          fill={fs.full}
        />
      </div>

      <div className="new-paste-below">
        <JumpBackIn />
        <RecentPastes />
      </div>
    </div>
  );
}

function positiveInt(v: string | null): number | null {
  const n = Number(v);
  return v && Number.isInteger(n) && n > 0 ? n : null;
}
