import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { Select } from "../ui/Select";
import { useToast } from "../ui/Toast";
import { docsApi } from "../../api/documents";
import { groupsApi } from "../../api/groups";
import { useAuth } from "../../hooks/useAuth";
import { EditorKindTabs } from "../document/EditorKindTabs";
import type { EditorMode } from "../document/DocEditor";
import { CollectionSelect } from "../collection/CollectionSelect";
import { LINK_PRIVACY } from "../../lib/secretLink";
import { PRIVACY_OPTIONS, SUPPORTED_LANGUAGES } from "../../lib/constants";
import { getDefaultGroupId, getDefaultLanguage, getDefaultPrivacy } from "../../lib/pasteDefaults";
import { MARKDOWN_LANGUAGE, isMarkdownDoc } from "../../lib/markdown";
import { CHECKLIST_LANGUAGE } from "../../lib/checklist";
import { SHEET_LANGUAGE } from "../../lib/sheet";
import { DIAGRAM_LANGUAGE } from "../diagram";

const KIND_LANGUAGE: Record<Exclude<EditorMode, "code">, string> = {
  markdown: MARKDOWN_LANGUAGE,
  checklist: CHECKLIST_LANGUAGE,
  sheet: SHEET_LANGUAGE,
  diagram: DIAGRAM_LANGUAGE,
};

const PLACEHOLDER: Record<EditorMode, string> = {
  code: "Untitled paste",
  markdown: "Untitled document",
  checklist: "Untitled checklist",
  sheet: "Untitled sheet",
  diagram: "Untitled diagram",
};

interface NewPasteDialogProps {
  open: boolean;
  onClose: () => void;
  onCreated: (slug: string) => void;
  /** Set when there's no room for another pane: creating is blocked so no paste is made with nowhere to open it. */
  blockedReason?: string | null;
}

/**
 * Mux's quick create: pick a kind, title and who can see it. The paste is created empty right
 * away and opens in a pane in Edit mode, where the content is written.
 */
export function NewPasteDialog({ open, onClose, onCreated, blockedReason }: NewPasteDialogProps) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const { toast } = useToast();

  const [mode, setMode] = useState<EditorMode>("code");
  const [title, setTitle] = useState("");
  const [language, setLanguage] = useState("plaintext");
  const [privacy, setPrivacy] = useState("public");
  const [groupId, setGroupId] = useState<number | null>(null);
  const [collectionId, setCollectionId] = useState<number | null>(null);

  // Start from the user's saved defaults each time it opens (an old "markdown" default opens that kind).
  useEffect(() => {
    if (!open) return;
    const saved = getDefaultLanguage();
    setMode(isMarkdownDoc(saved) ? "markdown" : "code");
    setLanguage(isMarkdownDoc(saved) ? "plaintext" : saved);
    setTitle("");
    const savedPrivacy = getDefaultPrivacy();
    setPrivacy(savedPrivacy === LINK_PRIVACY ? "private" : savedPrivacy);
    setGroupId(getDefaultGroupId());
    setCollectionId(null);
  }, [open]);

  const { data: groupsData } = useQuery({
    queryKey: ["my-groups"],
    queryFn: () => groupsApi.list(),
    enabled: open,
  });
  const groups = groupsData?.groups ?? [];
  const groupName = groups.find((g) => g.id === groupId)?.name;
  const needsGroup = privacy === "group" && groupId === null;

  const create = useMutation({
    mutationFn: () =>
      docsApi.create({
        blank: true,
        content: "",
        title: title.trim() || undefined,
        language: mode === "code" ? language : KIND_LANGUAGE[mode],
        privacy,
        group_id: privacy === "group" ? groupId ?? undefined : undefined,
        collection_id: collectionId ?? undefined,
      }),
    onSuccess: (data) => {
      if (user?.handle) qc.invalidateQueries({ queryKey: ["profile", user.handle] });
      if (collectionId !== null) {
        qc.invalidateQueries({ queryKey: ["collections"] });
        qc.invalidateQueries({ queryKey: ["collection", collectionId] });
      }
      qc.invalidateQueries({ queryKey: ["my-docs-recent"] });
      qc.invalidateQueries({ queryKey: ["mux-picker", "mine"] });
      onCreated(data.slug);
      onClose();
    },
    onError: (e: unknown) => toast(e instanceof Error ? e.message : "Could not create the paste", "error"),
  });

  const disabled = !!blockedReason || needsGroup;
  const field = (label: string, control: JSX.Element) => (
    <label style={{ display: "flex", flexDirection: "column", gap: 4, flex: "1 1 150px", minWidth: 0 }}>
      <span style={{ fontSize: 12, color: "var(--color-ink-3)" }}>{label}</span>
      {control}
    </label>
  );

  return (
    <Modal open={open} onClose={onClose} title="New paste" width={560}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!disabled && !create.isPending) create.mutate();
        }}
        style={{ display: "flex", flexDirection: "column", gap: 14 }}
      >
        <div style={{ overflowX: "auto" }}>
          <EditorKindTabs mode={mode} onChange={setMode} />
        </div>

        <input
          className="pp-input"
          autoFocus
          placeholder={PLACEHOLDER[mode]}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          aria-label="Title"
          style={{ width: "100%" }}
        />

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {mode === "code" &&
            field("Language", <Select value={language} options={SUPPORTED_LANGUAGES} onChange={(e) => setLanguage(e.target.value)} />)}
          {field(
            "Who can see it",
            <Select
              value={privacy}
              options={PRIVACY_OPTIONS.map((o) => ({ value: o.value, label: o.value === "private" ? "Only me" : o.label }))}
              onChange={(e) => setPrivacy(e.target.value)}
            />
          )}
          {privacy === "group" &&
            field(
              "Group",
              <Select
                value={groupId?.toString() ?? ""}
                options={[{ value: "", label: "Select group…" }, ...groups.map((g) => ({ value: String(g.id), label: g.name }))]}
                onChange={(e) => setGroupId(e.target.value ? Number(e.target.value) : null)}
              />
            )}
          {field(
            "Collection",
            <CollectionSelect value={collectionId} onChange={setCollectionId} privacy={privacy} groupId={groupId} groupName={groupName} />
          )}
        </div>

        <p style={{ margin: 0, fontSize: 12, color: blockedReason ? "var(--color-red, #f87171)" : "var(--color-ink-3)" }} role={blockedReason ? "alert" : undefined}>
          {blockedReason ?? "It's created empty and opens in a pane, ready to edit."}
        </p>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <Button type="submit" size="sm" loading={create.isPending} disabled={disabled}>Create and edit</Button>
        </div>
      </form>
    </Modal>
  );
}
