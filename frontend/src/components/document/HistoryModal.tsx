import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { docsApi, type RevisionDiff } from "../../api/documents";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { Spinner } from "../ui/Spinner";
import { useToast } from "../ui/Toast";
import { formatDate, formatRelative } from "../../lib/utils";
import { usePagedList } from "../../hooks/usePagedList";
import { LoadMore } from "../ui/LoadMore";

interface Props {
  open: boolean;
  onClose: () => void;
  slug: string;
  /** The paste's current updated_at, sent with a restore so newer edits aren't overwritten. */
  updatedAt: number;
  isDiagram: boolean;
  isSheet?: boolean;
}

/** Version history of a paste: pick a version to see what it changed, and restore it if you may edit. */
export function HistoryModal({ open, onClose, slug, updatedAt, isDiagram, isSheet }: Props) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [selected, setSelected] = useState<number | null>(null);

  const list = usePagedList({
    queryKey: ["revisions", slug, updatedAt],
    fetchPage: (page) => docsApi.revisions(slug, page),
    items: (p) => p.revisions,
    enabled: open,
  });
  const revisions = list.items;

  // Default to the newest version each time the list loads.
  useEffect(() => {
    if (!open) return setSelected(null);
    if (selected === null && revisions.length) setSelected(revisions[0].version);
  }, [open, revisions, selected]);

  const detail = useQuery({
    queryKey: ["revision", slug, selected],
    queryFn: () => docsApi.revision(slug, selected!),
    enabled: open && selected !== null,
  });

  const restore = useMutation({
    mutationFn: (version: number) => docsApi.restore(slug, version, updatedAt),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["doc", slug] });
      qc.invalidateQueries({ queryKey: ["revisions", slug] });
      toast("Version restored", "success");
      onClose();
    },
    onError: (err: any) =>
      toast(err?.status === 409 ? "This paste changed since you opened it. Reload and try again." : err?.message ?? "Could not restore", "error"),
  });

  const current = revisions.find((r) => r.version === selected);

  return (
    <Modal open={open} onClose={onClose} title="Version history" width={900}>
      {list.isLoading ? (
        <div style={{ display: "flex", justifyContent: "center", padding: 32 }}><Spinner /></div>
      ) : revisions.length === 0 ? (
        <p style={{ fontSize: 13, color: "var(--color-ink-3)", margin: 0 }}>
          No history yet. Versions are kept from now on, each time someone saves a change.
        </p>
      ) : (
        <div className="history-layout">
          <ol className="history-list" aria-label="Versions">
            {revisions.map((r) => (
              <li key={r.version}>
                <button
                  type="button"
                  className={`history-item${r.version === selected ? " active" : ""}`}
                  onClick={() => setSelected(r.version)}
                  aria-current={r.version === selected}
                >
                  <span className="history-item-when" title={formatDate(r.version)}>
                    {formatRelative(r.version)}
                    {r.current && <span className="history-current">Current</span>}
                  </span>
                  <span className="history-item-who">
                    {r.editor ? `@${r.editor.handle}` : "Earlier version"}
                  </span>
                </button>
              </li>
            ))}
            {list.hasNextPage && (
              <li>
                <LoadMore label="Older versions" hasNextPage isFetchingNextPage={list.isFetchingNextPage} fetchNextPage={list.fetchNextPage} />
              </li>
            )}
          </ol>

          <div className="history-detail">
            {current && (
              <div className="history-detail-head">
                <div style={{ minWidth: 0 }}>
                  <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: "var(--color-ink)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {current.title}
                  </p>
                  <p style={{ margin: 0, fontSize: 12, color: "var(--color-ink-3)" }}>
                    {formatDate(current.version)}{current.editor ? ` · @${current.editor.handle}` : ""}
                    {detail.data && !detail.data.diff.truncated && (
                      <> · <span style={{ color: "var(--color-green)" }}>+{detail.data.diff.added}</span>{" "}
                        <span style={{ color: "#f87171" }}>−{detail.data.diff.removed}</span></>
                    )}
                  </p>
                </div>
                {list.first?.can_restore && !current.current && (
                  <Button size="sm" variant="ghost" loading={restore.isPending} onClick={() => restore.mutate(current.version)}>
                    Restore this version
                  </Button>
                )}
              </div>
            )}
            {isDiagram && <p className="history-note">Diagrams are compared by their text labels.</p>}
            {isSheet && <p className="history-note">Sheets are compared row by row; cells in a row are separated by tabs.</p>}
            {detail.isLoading ? (
              <div style={{ display: "flex", justifyContent: "center", padding: 32 }}><Spinner /></div>
            ) : detail.data ? (
              <DiffView diff={detail.data.diff} first={detail.data.against === null} />
            ) : null}
          </div>
        </div>
      )}
    </Modal>
  );
}

function DiffView({ diff, first }: { diff: RevisionDiff; first: boolean }) {
  if (diff.truncated) return <p className="history-note">This change is too large to show line by line.</p>;
  return (
    <>
      {diff.title_changed && (
        <p className="history-note">
          Title: <del>{diff.title_changed.from}</del> → <strong>{diff.title_changed.to}</strong>
        </p>
      )}
      {diff.hunks.length === 0 ? (
        !diff.title_changed && <p className="history-note">No changes to the content in this version.</p>
      ) : (
        <div className="history-diff" role="table" aria-label={first ? "Content of the first version" : "Changes in this version"}>
          {diff.hunks.map((h, i) => (
            <div key={i} className="history-hunk">
              {!first && <div className="history-hunk-head">@@ −{h.oldStart},{h.oldLines} +{h.newStart},{h.newLines} @@</div>}
              {h.lines.map((l, j) => (
                <div key={j} className={`history-line history-line-${l.type}`} role="row">
                  <span className="history-ln" aria-hidden="true">{l.oldNo ?? ""}</span>
                  <span className="history-ln" aria-hidden="true">{l.newNo ?? ""}</span>
                  <span className="history-sign" aria-label={l.type === "add" ? "added" : l.type === "del" ? "removed" : undefined}>
                    {l.type === "add" ? "+" : l.type === "del" ? "−" : " "}
                  </span>
                  <span className="history-text">{l.text || " "}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
