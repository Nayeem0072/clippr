import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ApiError } from "../../api/client";
import { linksApi, type LinkView } from "../../api/links";
import { ChecklistView } from "../../components/checklist/ChecklistView";
import { isDiagramDoc, LazyDiagramCanvas } from "../../components/diagram";
import { DocViewer } from "../../components/document/DocViewer";
import LinkRequestForm from "../../components/document/LinkRequestForm";
import { useAuth } from "../../hooks/useAuth";
import { SheetView } from "../../components/sheet/SheetView";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { PageLoader } from "../../components/ui/Spinner";
import { useToast } from "../../components/ui/Toast";
import { isChecklistDoc } from "../../lib/checklist";
import { copyText } from "../../lib/clipboard";
import { isSheetDoc, sheetTsv } from "../../lib/sheet";
import { formatDateTime } from "../../lib/utils";

type OpenDoc = Extract<LinkView, { open: true }>["doc"];

function PasteBody({ doc, tab, onTabChange }: { doc: OpenDoc; tab: number; onTabChange: (i: number) => void }) {
  if (isDiagramDoc(doc.language)) return <LazyDiagramCanvas value={doc.content} editable={false} height="var(--diagram-view-h)" />;
  if (isSheetDoc(doc.language)) return <SheetView slug="" content={doc.content} canEdit={false} tab={tab} onTabChange={onTabChange} />;
  if (isChecklistDoc(doc.language)) return <ChecklistView slug="" content={doc.content} canCheck={false} />;
  return <DocViewer html={doc.highlighted_html ?? ""} language={doc.language} content={doc.content} />;
}

/** /s/:key — a paste opened with its secret link, read-only; once the link has expired, its title and a request form. */
export default function SecretLinkPage() {
  const { key = "" } = useParams<{ key: string }>();
  const { user } = useAuth();
  const { toast } = useToast();
  const [tab, setTab] = useState(0);
  const { data, isLoading, error } = useQuery({
    queryKey: ["secret-link", key],
    queryFn: () => linksApi.view(key),
    staleTime: 0,
    retry: (n, e) => !(e instanceof ApiError && e.status === 404) && n < 2,
  });

  useEffect(() => {
    if (!data) return;
    document.title = `${data.title || "Untitled"} — clippr`;
    return () => { document.title = "Clippr"; };
  }, [data?.title]); // eslint-disable-line react-hooks/exhaustive-deps

  if (isLoading) return <PageLoader />;
  if (!data) {
    const gone = error instanceof ApiError && error.status === 404;
    return (
      <div className="link-closed">
        <h1>{gone ? "This link doesn't work" : "Couldn't load this paste"}</h1>
        <p>{gone ? "The owner may have turned it off, or part of the address is missing." : "Check your connection and reload the page."}</p>
        <Link to="/">Go to the home page</Link>
      </div>
    );
  }

  if (!data.open) {
    return (
      <div className="link-closed">
        <h1>{data.title || "Untitled"}</h1>
        {user?.handle === data.owner.handle ? (
          <p>Your link closed on {formatDateTime(data.expires_at)}. To open it again, find this paste in your <Link to="/library">Library</Link> and use its Secret link button.</p>
        ) : (
          <>
            <p>This link closed on {formatDateTime(data.expires_at)}. Ask @{data.owner.handle} to open it again.</p>
            <LinkRequestForm linkKey={key} owner={data.owner.handle} />
          </>
        )}
      </div>
    );
  }

  const { doc } = data;
  const handleCopy = async () => {
    try {
      await copyText(isSheetDoc(doc.language) ? sheetTsv(doc.content, tab) : doc.content);
      toast("Copied", "success");
    } catch {
      toast("Couldn't copy to the clipboard", "error");
    }
  };

  return (
    <div className="page-col space-y-5">
      <header className="link-head">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink">{data.title || "Untitled"}</h1>
          <p>Shared by @{data.owner.handle} · open until {formatDateTime(data.expires_at)}</p>
        </div>
        <Badge>{doc.language}</Badge>
        {!isDiagramDoc(doc.language) && <Button size="sm" onClick={handleCopy}>Copy content</Button>}
      </header>
      <div className="doc-content" style={{ background: "var(--color-paste-bg)" }}>
        <PasteBody doc={doc} tab={tab} onTabChange={setTab} />
      </div>
    </div>
  );
}
