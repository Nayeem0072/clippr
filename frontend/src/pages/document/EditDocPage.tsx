import { useState, useEffect, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { docsApi } from "../../api/documents";
import { groupsApi } from "../../api/groups";
import { useAuth } from "../../hooks/useAuth";
import { usePageTip } from "../../hooks/useTips";
import { editorTips } from "../../lib/tips";
import { DocEditor } from "../../components/document/DocEditor";
import { StickyEditorHeader } from "../../components/document/StickyEditorHeader";
import { isDiagramDoc, isDiagramEmpty, type DiagramCanvasHandle } from "../../components/diagram";
import { buildDiagramPayload } from "../../lib/diagramExport";
import { isChecklistDoc, isChecklistEmpty } from "../../lib/checklist";
import { isMarkdownDoc } from "../../lib/markdown";
import { isSheetDoc, isSheetEmpty } from "../../lib/sheet";
import { Button } from "../../components/ui/Button";
import { FullscreenToggle } from "../../components/ui/FullscreenToggle";
import { useFullscreen } from "../../hooks/useFullscreen";
import { PageLoader } from "../../components/ui/Spinner";
import { useToast } from "../../components/ui/Toast";
import { ApiError } from "../../api/client";
import { useLiveDoc } from "../../hooks/useLiveDoc";
import { useEditingHeartbeat } from "../../hooks/useEditingHeartbeat";
import { EditorsBadge } from "../../components/document/EditorsBadge";

export default function EditDocPage() {
  const { slug } = useParams<{ slug: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { toast } = useToast();
  const fs = useFullscreen();

  const { data, isLoading } = useQuery({
    queryKey: ["doc", slug],
    queryFn: () => docsApi.get(slug!),
  });

  const editLang = data?.doc.language;
  usePageTip(editLang === undefined ? [] : editorTips(
    isDiagramDoc(editLang) ? "diagram" : isChecklistDoc(editLang) ? "checklist" : isSheetDoc(editLang) ? "sheet" : isMarkdownDoc(editLang) ? "markdown" : "code",
  ), !!data);
  const { data: groupsData } = useQuery({
    queryKey: ["my-groups"],
    queryFn: () => groupsApi.list(),
  });

  const [form, setForm] = useState({
    title: "",
    content: "",
    language: "plaintext",
    privacy: "public",
    groupId: null as number | null,
  });

  const isDiagram = isDiagramDoc(data?.doc.language);
  const isChecklist = isChecklistDoc(data?.doc.language);
  const isMarkdown = isMarkdownDoc(data?.doc.language);
  const isSheet = isSheetDoc(data?.doc.language);
  // Group members may edit a group paste's title and content; privacy stays with the owner.
  const isOwner = !!data && data.doc.owner_id === user?.id;
  const diagramRef = useRef<DiagramCanvasHandle>(null);

  // Tell others we're editing, and show who else is. Don't apply their saves here (it would
  // reset the form); the save below sends the version we loaded and gets a 409 if it's stale.
  const canEdit = !!data?.doc.can_edit;
  useEditingHeartbeat(slug, canEdit);
  const otherEditors = useLiveDoc(slug, data?.doc.updated_at, { enabled: canEdit, apply: false });

  useEffect(() => {
    if (data?.doc) {
      const d = data.doc;
      setForm({
        title: d.title,
        content: d.content,
        language: d.language,
        privacy: d.privacy,
        groupId: d.group_id,
      });
    }
  }, [data]);

  const update = useMutation({
    mutationFn: async () => {
      const common = {
        title: form.title,
        expected_updated_at: data!.doc.updated_at,
        ...(isOwner
          ? {
              privacy: form.privacy as any,
              group_id: form.privacy === "group" ? form.groupId ?? undefined : undefined,
            }
          : {}),
      };
      if (isDiagram) {
        // A diagram stays a diagram: send the live scene, never a language change.
        const json = diagramRef.current?.getJSON() ?? form.content;
        if (isDiagramEmpty(json)) throw new Error("A diagram can't be empty");
        return docsApi.update(slug!, { ...common, ...(await buildDiagramPayload(json)) });
      }
      if (isChecklist) {
        if (isChecklistEmpty(form.content)) throw new Error("A checklist needs at least one item");
        return docsApi.update(slug!, { ...common, content: form.content });
      }
      if (isSheet) {
        if (isSheetEmpty(form.content)) throw new Error("A sheet can't be empty");
        return docsApi.update(slug!, { ...common, content: form.content });
      }
      return docsApi.update(slug!, { ...common, content: form.content, language: form.language });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["doc", slug] });
      if (user?.handle) qc.invalidateQueries({ queryKey: ["profile", user.handle] });
      navigate(`/docs/${slug}`);
      toast("Saved", "success");
    },
    onError: (e: any) =>
      toast(
        e instanceof ApiError && e.status === 409
          ? "Someone else saved this paste. Copy your changes, then reload."
          : e.message,
        "error"
      ),
  });

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        if (!update.isPending) update.mutate();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [update.isPending]);

  if (isLoading) return <PageLoader />;
  if (!data || !data.doc.can_edit) {
    navigate(`/docs/${slug}`);
    return null;
  }

  return (
    <div className={`page-col editor-page${fs.full ? " is-full" : ""}`}>
      <StickyEditorHeader
        title={isDiagram ? "Edit diagram" : isChecklist ? "Edit checklist" : isSheet ? "Edit sheet" : isMarkdown ? "Edit Markdown" : "Edit paste"}
        subtitle={otherEditors.length > 0 ? <EditorsBadge editors={otherEditors} also /> : undefined}
      >
        <FullscreenToggle full={fs.full} onToggle={fs.toggle} />
        <Button variant="ghost" onClick={() => navigate(`/docs/${slug}`)}>Cancel</Button>
        <Button onClick={() => update.mutate()} loading={update.isPending} title="Save (⌘S / Ctrl+S)">
          <span>Save<span className="save-label-long"> changes</span></span>
          <kbd className="save-kbd" aria-hidden="true">⌘S</kbd>
        </Button>
      </StickyEditorHeader>

      <div className="pp-card editor-card">
        <DocEditor
          {...form}
          groupId={form.groupId}
          userGroups={groupsData?.groups ?? []}
          onChange={(f, v) => setForm((prev) => ({ ...prev, [f]: v }))}
          mode={isDiagram ? "diagram" : isChecklist ? "checklist" : isSheet ? "sheet" : isMarkdown ? "markdown" : "code"}
          markdown={isMarkdown ? form.content : ""}
          onMarkdownChange={(v) => setForm((prev) => ({ ...prev, content: v }))}
          checklist={isChecklist ? data.doc.content : ""}
          onChecklistChange={(v) => setForm((prev) => ({ ...prev, content: v }))}
          sheet={isSheet ? data.doc.content : ""}
          onSheetChange={(v) => setForm((prev) => ({ ...prev, content: v }))}
          diagram={isDiagram ? data.doc.content : null}
          diagramRef={diagramRef}
          canChangePrivacy={isOwner}
          hasLink={!!data.doc.link}
          fill={fs.full}
        />
      </div>
    </div>
  );
}
