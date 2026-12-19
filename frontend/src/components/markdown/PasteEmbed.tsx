import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { docsApi } from "../../api/documents";
import { ApiError } from "../../api/client";
import { Spinner } from "../ui/Spinner";
import { isChecklistDoc } from "../../lib/checklist";
import { isSheetDoc } from "../../lib/sheet";
import { isMarkdownDoc } from "../../lib/markdown";
import { embedKindLabel } from "../../lib/pasteEmbeds";
import { isDiagramDoc, LazyDiagramCanvas } from "../diagram";
import { ChecklistView } from "../checklist/ChecklistView";
import { SheetView } from "../sheet/SheetView";
import { DocViewer } from "../document/DocViewer";
import { MarkdownView } from "./MarkdownView";

/** Code embeds show this many lines until "Show all". */
export const EMBED_CODE_LINES = 12;

const NO_ACCESS = new Set([401, 403, 404]);

const icon = (d: React.ReactNode) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);

function kindIcon(language: string) {
  if (isChecklistDoc(language)) return icon(<><polyline points="9 11 12 14 22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /></>);
  if (isSheetDoc(language)) return icon(<><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M3 15h18M9 3v18" /></>);
  if (isDiagramDoc(language)) return icon(<><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /><path d="M10 6.5h4a2 2 0 0 1 2 2V14" /></>);
  if (isMarkdownDoc(language)) return icon(<><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /></>);
  return icon(<><polyline points="16 18 22 12 16 6" /><polyline points="8 6 2 12 8 18" /></>);
}

function CodeBody({ html, content, language }: { html: string; content: string; language: string }) {
  const [all, setAll] = useState(false);
  const lines = content.split("\n").length;
  const clipped = !all && lines > EMBED_CODE_LINES;
  return (
    <>
      <div className={clipped ? "paste-embed-clip" : undefined}>
        <DocViewer html={html} language={language} content={content} />
      </div>
      {clipped && (
        <button type="button" className="paste-embed-more" onClick={() => setAll(true)}>
          Show all {lines} lines
        </button>
      )}
    </>
  );
}

/**
 * Another paste shown inside a Markdown paste, with a link to open it. It is read-only, except
 * that people who may tick a checklist can tick it here (not with `readOnly`). A paste the viewer
 * can't see (private, deleted or never there) shows the same locked box, with no title. Embeds
 * inside it stay links.
 */
export function PasteEmbed({ slug, readOnly }: { slug: string; readOnly?: boolean }) {
  const q = useQuery({
    queryKey: ["embed", slug],
    queryFn: () => docsApi.get(slug, { countView: false }),
    staleTime: 0,
    retry: (n, e) => !(e instanceof ApiError && NO_ACCESS.has(e.status)) && n < 2,
  });

  if (q.isLoading) {
    return (
      <div className="paste-embed paste-embed-note" data-testid="paste-embed">
        <Spinner />
      </div>
    );
  }
  if (q.error || !q.data) {
    const locked = q.error instanceof ApiError && NO_ACCESS.has(q.error.status);
    return (
      <div className="paste-embed paste-embed-note paste-embed-locked" data-testid="paste-embed">
        {locked
          ? icon(<><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></>)
          : icon(<><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></>)}
        <span>
          {locked ? "You don't have access to this paste." : <>Couldn't load this paste. <Link to={`/docs/${slug}`}>Open it</Link></>}
        </span>
      </div>
    );
  }

  const doc = q.data.doc;
  let body: React.ReactNode;
  if (isDiagramDoc(doc.language)) {
    body = (
      <div className="paste-embed-diagram">
        <LazyDiagramCanvas value={doc.content} editable={false} />
      </div>
    );
  } else if (isChecklistDoc(doc.language)) {
    body = <ChecklistView slug={doc.slug} content={doc.content} canCheck={!readOnly && !!doc.can_check} queryKey={["embed", slug]} />;
  } else if (isSheetDoc(doc.language)) {
    body = <SheetView slug={doc.slug} content={doc.content} canEdit={false} maxHeight="360px" />;
  } else if (isMarkdownDoc(doc.language)) {
    body = <MarkdownView content={doc.content} />;
  } else {
    body = <CodeBody html={doc.highlighted_html ?? ""} content={doc.content} language={doc.language} />;
  }

  return (
    <section className="paste-embed" data-testid="paste-embed" aria-label={`Embedded paste: ${doc.title || "Untitled"}`}>
      <header className="paste-embed-head">
        <span className="paste-embed-icon">{kindIcon(doc.language)}</span>
        <span className="paste-embed-title">{doc.title || "Untitled"}</span>
        <span className="paste-embed-meta">
          {embedKindLabel(doc.language)}
          <span className="paste-embed-owner"> · @{doc.owner.handle}</span>
        </span>
        <Link className="paste-embed-open" to={`/docs/${doc.slug}`}>Open ↗</Link>
      </header>
      <div className="paste-embed-body">{body}</div>
    </section>
  );
}
