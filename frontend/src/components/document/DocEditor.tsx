import { useState, type Ref } from "react";
import { useQuery } from "@tanstack/react-query";
import { CodeEditor } from "../ui/CodeEditor";
import { detectLanguage } from "../../lib/detectLanguage";
import { Select } from "../ui/Select";
import { BottomSheet } from "../ui/BottomSheet";
import { collectionsApi } from "../../api/collections";
import { useIsMobile } from "../../hooks/useIsMobile";
import { settingsSummary, shouldDetectLanguage } from "../../lib/pasteSettings";
import { SUPPORTED_LANGUAGES, PRIVACY_OPTIONS } from "../../lib/constants";
import { setDefaultLanguage, setDefaultPrivacy, setDefaultGroupId } from "../../lib/pasteDefaults";
import type { Group } from "../../api/groups";
import { LazyDiagramCanvas, type DiagramCanvasHandle } from "../diagram";
import { ChecklistEditor } from "../checklist/ChecklistEditor";
import { SheetEditor } from "../sheet/SheetEditor";
import { MarkdownEditor } from "../markdown/MarkdownEditor";
import { LINK_PRIVACY } from "../../lib/secretLink";
import LinkDaysInput from "./LinkDaysInput";
import { CollectionSelect } from "../collection/CollectionSelect";

export type EditorMode = "code" | "markdown" | "checklist" | "sheet" | "diagram";

interface DocEditorProps {
  /** Full screen: the editor fills the space it is given (see .is-full in index.css). */
  fill?: boolean;
  title: string;
  content: string;
  language: string;
  privacy: string;
  groupId: number | null;
  userGroups: Group[];
  showSetDefault?: boolean;
  onSetDefault?: () => void;
  onChange: (field: string, value: string | number | null) => void;
  /** "markdown" / "checklist" / "sheet" / "diagram" swap the code editor and language picker for a Markdown editor / to-do list / spreadsheet / canvas. */
  mode?: EditorMode;
  markdown?: string;
  onMarkdownChange?: (content: string) => void;
  checklist?: string;
  onChecklistChange?: (content: string) => void;
  /** Sheet mode: read on mount only. */
  sheet?: string;
  onSheetChange?: (content: string) => void;
  diagram?: string | null;
  onDiagramChange?: (json: string) => void;
  diagramRef?: Ref<DiagramCanvasHandle>;
  /** When given (new pastes), shows a collection picker next to privacy. */
  collectionId?: number | null;
  onCollectionChange?: (id: number | null) => void;
  /** False for group members editing someone else's paste: only the owner changes who can see it. */
  canChangePrivacy?: boolean;
  /** When given (new pastes), "Secret link" can be picked under who can see it, open for this many days (as typed). */
  linkDays?: string;
  onLinkDaysChange?: (days: string) => void;
  /** The paste being edited has a secret link, so "private" is shown as "Secret link". */
  hasLink?: boolean;
}

const SettingsIcon = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
    <path d="M2 4h6M11 4h1M2 10h1M6 10h6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    <circle cx="9.5" cy="4" r="1.5" stroke="currentColor" strokeWidth="1.3" />
    <circle cx="4.5" cy="10" r="1.5" stroke="currentColor" strokeWidth="1.3" />
  </svg>
);

const ChevronIcon = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
    <path d="M5 3l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/**
 * The paste editor card shared by New and Edit: a large title, the paste's settings (language,
 * who can see it, collection) on one row of compact pickers (on phones, one line that opens a
 * bottom sheet), then the editor for the paste's kind. The kind tabs live in the page header
 * (EditorKindTabs), since a paste's kind can't change once it's saved.
 */
export function DocEditor({
  title, content, language, privacy, groupId, userGroups, showSetDefault, onSetDefault, onChange,
  mode = "code", diagram = null, onDiagramChange, diagramRef,
  checklist = "", onChecklistChange, sheet = "", onSheetChange, markdown = "", onMarkdownChange,
  collectionId, onCollectionChange, canChangePrivacy = true, fill = false,
  linkDays, onLinkDaysChange, hasLink = false,
}: DocEditorProps) {
  const isDiagram = mode === "diagram";
  const isChecklist = mode === "checklist";
  const isMarkdown = mode === "markdown";
  const isSheet = mode === "sheet";
  const isMobile = useIsMobile();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [defaultSaved, setDefaultSaved] = useState(false);
  // Set when the language came from what was pasted; cleared when the user picks one.
  const [detected, setDetected] = useState(false);

  const hasCollection = !!onCollectionChange;
  const { data: collectionsData } = useQuery({
    queryKey: ["collections"],
    queryFn: () => collectionsApi.list(),
    enabled: hasCollection,
  });
  const groupName = userGroups.find((g) => g.id === groupId)?.name;
  const collectionName = collectionsData?.collections.find((c) => c.id === collectionId)?.name;

  function handleSetDefault() {
    setDefaultLanguage(language);
    setDefaultPrivacy(privacy);
    setDefaultGroupId(privacy === "group" ? groupId : null);
    setDefaultSaved(true);
    setTimeout(() => setDefaultSaved(false), 2000);
    onSetDefault?.();
  }

  const setDefaultButton = showSetDefault && (
    <button type="button" className={`paste-settings-default${defaultSaved ? " done" : ""}`} onClick={handleSetDefault}>
      {defaultSaved ? "✓ Defaults saved" : "Make these my defaults"}
    </button>
  );

  /** The pickers themselves; `labelled` adds visible labels (the phone sheet). */
  const fields = (labelled: boolean) => {
    const row = (label: string, control: JSX.Element) =>
      labelled ? (
        <div className="paste-settings-field">
          <span className="paste-settings-label" aria-hidden="true">{label}</span>
          {control}
        </div>
      ) : (
        control
      );
    return (
      <>
        {mode === "code" &&
          row(
            "Language",
            <div className="paste-settings-lang">
              <Select
                value={language}
                options={SUPPORTED_LANGUAGES}
                onChange={(e) => {
                  setDetected(false);
                  onChange("language", e.target.value);
                }}
                aria-label="Language"
              />
              {detected && <span className="paste-settings-detected" role="status">detected</span>}
            </div>
          )}
        {canChangePrivacy &&
          row(
            "Who can see it",
            <Select
              value={privacy}
              options={[
                ...PRIVACY_OPTIONS.map((o) => ({ value: o.value, label: o.value === "private" ? (hasLink ? "Secret link" : "Only me") : o.label })),
                ...(onLinkDaysChange ? [{ value: LINK_PRIVACY, label: "Secret link" }] : []),
              ]}
              onChange={(e) => onChange("privacy", e.target.value)}
              aria-label="Who can see it"
            />
          )}
        {hasLink && privacy !== "private" && (
          <span className="paste-settings-note" role="status">Saving turns off this paste's secret link for good.</span>
        )}
        {onLinkDaysChange && privacy === LINK_PRIVACY &&
          row("Link", <LinkDaysInput value={linkDays ?? ""} onChange={onLinkDaysChange} />)}
        {canChangePrivacy && privacy === "group" &&
          row(
            "Group",
            <Select
              value={groupId?.toString() ?? ""}
              options={[
                { value: "", label: "Select group…" },
                ...userGroups.map((g) => ({ value: String(g.id), label: g.name })),
              ]}
              onChange={(e) => onChange("groupId", e.target.value ? Number(e.target.value) : null)}
              aria-label="Group"
            />
          )}
        {hasCollection &&
          row(
            "Collection",
            <CollectionSelect
              value={collectionId ?? null}
              onChange={onCollectionChange!}
              privacy={privacy}
              groupId={groupId}
              groupName={groupName}
            />
          )}
      </>
    );
  };

  const summary = settingsSummary({
    mode, language, privacy: hasLink && privacy === "private" ? LINK_PRIVACY : privacy, groupName, showPrivacy: canChangePrivacy,
    collectionName, showCollection: hasCollection,
  });
  const hasSettings = summary !== "";

  return (
    <div className="doc-editor">
      <input
        className="doc-editor-title"
        placeholder={isDiagram ? "Untitled diagram" : isChecklist ? "Untitled checklist" : isSheet ? "Untitled sheet" : isMarkdown ? "Untitled document" : "Untitled paste"}
        value={title}
        onChange={(e) => onChange("title", e.target.value)}
        aria-label="Title"
      />

      {hasSettings && (isMobile ? (
        <>
          <button
            type="button"
            className="paste-settings-summary"
            onClick={() => setSheetOpen(true)}
            aria-haspopup="dialog"
            aria-label={`Paste settings: ${summary}${detected ? " (language detected)" : ""}`}
          >
            <SettingsIcon />
            <span className="paste-settings-summary-text">{summary}</span>
            <ChevronIcon />
          </button>
          <BottomSheet open={sheetOpen} onClose={() => setSheetOpen(false)} title="Paste settings">
            <div className="paste-settings-sheet">
              {fields(true)}
              {setDefaultButton}
              <button type="button" className="btn-orange paste-settings-done" onClick={() => setSheetOpen(false)}>Done</button>
            </div>
          </BottomSheet>
        </>
      ) : (
        <div className="paste-settings" role="group" aria-label="Paste settings">
          {fields(false)}
          <span style={{ flex: 1 }} />
          {setDefaultButton}
        </div>
      ))}

      <div className="doc-editor-body">
        {isDiagram ? (
          <LazyDiagramCanvas
            ref={diagramRef}
            value={diagram}
            editable
            onChange={(json) => onDiagramChange?.(json)}
            height={fill ? "100%" : "var(--diagram-editor-h)"}
          />
        ) : isChecklist ? (
          <ChecklistEditor value={checklist} onChange={(v) => onChecklistChange?.(v)} />
        ) : isSheet ? (
          <SheetEditor value={sheet} onChange={(v) => onSheetChange?.(v)} maxHeight={fill ? "none" : undefined} />
        ) : isMarkdown ? (
          <MarkdownEditor value={markdown} onChange={(v) => onMarkdownChange?.(v)} />
        ) : (
          <CodeEditor
            value={content}
            onChange={(v) => onChange("content", v)}
            language={language}
            placeholder="// Paste your code, config, or text here. The language is picked for you."
            minHeight={fill ? "0" : isMobile ? "300px" : "420px"}
            onPaste={(text) => {
              if (!shouldDetectLanguage(content, language)) return;
              const found = detectLanguage(text);
              if (found) {
                onChange("language", found);
                setDetected(true);
              }
            }}
          />
        )}
      </div>
    </div>
  );
}
