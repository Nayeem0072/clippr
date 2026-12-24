import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { linksApi, type SecretLink } from "../../api/links";
import type { Document } from "../../api/documents";
import { usePagedList } from "../../hooks/usePagedList";
import { copyText } from "../../lib/clipboard";
import { DEFAULT_LINK_DAYS, isLinkOpen, parseLinkDays, secretLinkUrl } from "../../lib/secretLink";
import { formatDateTime, formatRelative } from "../../lib/utils";
import { Button } from "../ui/Button";
import { LoadMore } from "../ui/LoadMore";
import { useToast } from "../ui/Toast";
import LinkDaysInput from "./LinkDaysInput";

interface SecretLinkPanelProps {
  slug: string;
  /** Null when the paste has no secret link. */
  link: SecretLink | null;
}

/** The owner's side of a paste's secret link: make it, copy it, open it again, answer requests, turn it off. */
export default function SecretLinkPanel({ slug, link }: SecretLinkPanelProps) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [days, setDays] = useState(DEFAULT_LINK_DAYS);
  const parsedDays = parseLinkDays(days);
  const open = !!link && isLinkOpen(link.expires_at);

  const requestsQ = usePagedList({
    queryKey: ["link-requests", slug],
    fetchPage: (page) => linksApi.requests(slug, page),
    items: (p) => p.requests,
    enabled: !!link,
    staleTime: 0,
  });
  const requests = requestsQ.items;

  const refreshBell = () => {
    qc.invalidateQueries({ queryKey: ["unread-count"] });
    qc.invalidateQueries({ queryKey: ["notifications"] });
  };
  useEffect(() => {
    if (requestsQ.dataUpdatedAt) refreshBell();
  }, [requestsQ.dataUpdatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const setLink = (next: SecretLink | null) => {
    qc.setQueryData<{ doc: Document }>(["doc", slug], (old) => old && { ...old, doc: { ...old.doc, link: next } });
    qc.invalidateQueries({ queryKey: ["link-requests", slug] });
    refreshBell();
  };
  const onError = (e: Error) => toast(e.message, "error");

  const openLink = useMutation({
    mutationFn: (n: number) => linksApi.open(slug, n),
    onSuccess: ({ link: next }) => {
      setLink(next);
      toast(`Link open until ${formatDateTime(next.expires_at)}`, "success");
    },
    onError,
  });
  const turnOff = useMutation({
    mutationFn: () => linksApi.turnOff(slug),
    onSuccess: () => {
      setLink(null);
      toast("Secret link turned off", "success");
    },
    onError,
  });
  const dismiss = useMutation({
    mutationFn: (id: number) => linksApi.dismiss(slug, id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["link-requests", slug] });
      refreshBell();
    },
    onError,
  });

  const handleCopy = async () => {
    try {
      await copyText(secretLinkUrl(link!.key));
      toast("Link copied", "success");
    } catch {
      toast("Couldn't copy to the clipboard", "error");
    }
  };

  return (
    <div className="link-panel">
      <p className="link-panel-status">
        {!link
          ? "Anyone with the link can read this paste, without an account, until it closes. After that they see only the title and can ask you to open it again."
          : open
            ? `Open until ${formatDateTime(link.expires_at)}. Anyone with the link can read this paste, including later edits.`
            : `Closed since ${formatDateTime(link.expires_at)}. Visitors see only the title.`}
      </p>

      {link && (
        <div className="link-panel-row">
          <input className="pp-input link-panel-url" readOnly value={secretLinkUrl(link.key)} aria-label="Secret link" onFocus={(e) => e.target.select()} />
          <Button size="sm" onClick={handleCopy}>Copy</Button>
        </div>
      )}

      {requests.length > 0 && (
        <section aria-label="Requests to open the link">
          <h3 className="link-panel-title">Asking to see it</h3>
          <ul className="link-requests">
            {requests.map((r) => (
              <li key={r.id}>
                <div>
                  <strong>{r.handle ? `@${r.handle}` : r.name}</strong>
                  <span className="link-request-when">{r.handle ? "" : "no account · "}{formatRelative(r.created_at)}</span>
                  {r.message && <p>{r.message}</p>}
                </div>
                <Button variant="ghost" size="sm" disabled={dismiss.isPending} onClick={() => dismiss.mutate(r.id)} aria-label={`Dismiss the request from ${r.handle ?? r.name}`}>
                  Dismiss
                </Button>
              </li>
            ))}
          </ul>
          <LoadMore hasNextPage={requestsQ.hasNextPage} isFetchingNextPage={requestsQ.isFetchingNextPage} fetchNextPage={requestsQ.fetchNextPage} />
        </section>
      )}

      <form
        className="link-panel-row link-panel-open"
        onSubmit={(e) => {
          e.preventDefault();
          if (parsedDays !== null) openLink.mutate(parsedDays);
        }}
      >
        <LinkDaysInput value={days} onChange={setDays} />
        <Button type="submit" size="sm" variant={open ? "ghost" : "primary"} loading={openLink.isPending} disabled={parsedDays === null}>
          {!link ? "Create link" : open ? "Change" : "Open again"}
        </Button>
      </form>
      {open && <p className="link-panel-hint">Days count from now.</p>}
      {link && !open && <p className="link-panel-hint">This opens the same link for everyone who has it.</p>}

      {link && (
        <Button variant="ghost" size="sm" loading={turnOff.isPending} onClick={() => turnOff.mutate()}>Turn off this link</Button>
      )}
    </div>
  );
}
