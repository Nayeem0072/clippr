import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { usePagedList } from "../../hooks/usePagedList";
import { LoadMore } from "../ui/LoadMore";
import { commentsApi, type PasteComment } from "../../api/comments";
import { useAuth } from "../../hooks/useAuth";
import { Button } from "../ui/Button";
import { useToast } from "../ui/Toast";
import { formatDate, formatRelative } from "../../lib/utils";
import { claudeReplyNote, mentionsClaude } from "../../lib/claudeRequest";
import { requestTip } from "../../lib/tips";

/** Split a comment into text and @mentions, so mentions can be styled (no HTML is injected). */
function renderBody(body: string) {
  const parts: React.ReactNode[] = [];
  const re = /(^|[^\w@.-])(@[a-z0-9][a-z0-9-]{2,31})(?![\w-])/gi;
  let last = 0;
  for (let m = re.exec(body); m; m = re.exec(body)) {
    const start = m.index + m[1].length;
    parts.push(body.slice(last, start));
    parts.push(<span key={start} className="comment-mention">{m[2]}</span>);
    last = start + m[2].length;
  }
  parts.push(body.slice(last));
  return parts;
}

/**
 * A comment's text, cut to a 3-line preview when it's longer; clicking (or Enter) shows all of it,
 * and "Show less" folds it again. Short comments render as-is.
 */
function CommentBody({ body, expandInitially = false }: { body: string; expandInitially?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(expandInitially);
  const [long, setLong] = useState(false);

  // Measure while folded: does the text run past three lines? Re-check when the width changes.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || expanded) return;
    const check = () => setLong(el.scrollHeight > el.clientHeight + 1);
    check();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(check) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [body, expanded]);

  const preview = !expanded;
  const expand = () => {
    if (window.getSelection()?.toString()) return; // selecting text, not clicking
    setExpanded(true);
  };

  return (
    <div className="comment-body-wrap">
      <div
        ref={ref}
        className={`comment-body${preview ? " comment-body-preview" : ""}${preview && long ? " comment-body-more" : ""}`}
        {...(preview && long
          ? {
              role: "button",
              tabIndex: 0,
              "aria-expanded": false,
              title: "Show the whole comment",
              onClick: expand,
              onKeyDown: (e: React.KeyboardEvent) => {
                if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setExpanded(true); }
              },
            }
          : {})}
      >
        {renderBody(body)}
      </div>
      {preview && long && (
        <button type="button" className="comment-more" onClick={() => setExpanded(true)} aria-hidden="true" tabIndex={-1}>
          Show more
        </button>
      )}
      {expanded && long && (
        <button type="button" className="comment-more" onClick={() => setExpanded(false)}>Show less</button>
      )}
    </div>
  );
}

function Composer({
  onSubmit,
  pending,
  placeholder,
  autoFocus,
  onCancel,
  initial = "",
  submitLabel = "Comment",
  claudeHint,
}: {
  onSubmit: (body: string) => Promise<unknown>;
  pending: boolean;
  placeholder: string;
  autoFocus?: boolean;
  onCancel?: () => void;
  initial?: string;
  submitLabel?: string;
  /** Shown under the box while the text mentions @claude. */
  claudeHint?: string;
}) {
  const [body, setBody] = useState(initial);
  const submit = async () => {
    if (!body.trim()) return;
    try {
      await onSubmit(body.trim());
      setBody("");
    } catch {
      // error toast shown by the mutation
    }
  };
  return (
    <div className="comment-composer">
      <textarea
        className="pp-input comment-textarea"
        value={body}
        placeholder={placeholder}
        maxLength={4000}
        autoFocus={autoFocus}
        aria-label={placeholder}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
          if (e.key === "Escape" && onCancel) onCancel();
        }}
      />
      {claudeHint && mentionsClaude(body) && (
        <p className="comment-claude-hint" role="status">{claudeHint}</p>
      )}
      <div className="comment-composer-actions">
        {onCancel && <Button variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>}
        <Button size="sm" loading={pending} disabled={!body.trim()} onClick={submit}>{submitLabel}</Button>
      </div>
    </div>
  );
}

/** Comment threads under a paste. Mention @claude to leave a request Claude picks up over MCP. */
export function CommentsPanel({ slug, canEdit = false }: { slug: string; canEdit?: boolean }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [replyTo, setReplyTo] = useState<number | null>(null);
  const [editing, setEditing] = useState<number | null>(null);

  const q = usePagedList({
    queryKey: ["comments", slug],
    fetchPage: (page) => commentsApi.list(slug, page),
    items: (p) => p.comments,
    refetchInterval: 15_000,
  });
  const data = q.first;
  const refresh = () => qc.invalidateQueries({ queryKey: ["comments", slug] });
  // Whose Claude answers @claude requests: the commenter's if they can edit the paste, else the owner's.
  const claudeNote = claudeReplyNote(!!data?.can_moderate);
  const onError = (err: any) => toast(err?.message ?? "Something went wrong", "error");

  const add = useMutation({
    mutationFn: ({ body, parent }: { body: string; parent?: number }) => commentsApi.add(slug, body, parent),
    onSuccess: (r) => {
      setReplyTo(null);
      refresh();
      if (r.comment.mentions_claude) toast(claudeNote, "success");
      else if (canEdit) requestTip("comment");
    },
    onError,
  });
  const edit = useMutation({
    mutationFn: ({ id, body }: { id: number; body: string }) => commentsApi.edit(id, body),
    onSuccess: () => { setEditing(null); refresh(); },
    onError,
  });
  const remove = useMutation({ mutationFn: (id: number) => commentsApi.remove(id), onSuccess: refresh, onError });

  const comments = q.items;
  const threads = useMemo(() => {
    const roots = comments.filter((c) => c.parent_id === null);
    return roots.map((r) => ({ root: r, replies: comments.filter((c) => c.parent_id === r.id) }));
  }, [comments]);
  // Arriving from a notification (#comment-<id>): show that comment in full and scroll to it.
  const hashId = (() => {
    const m = window.location.hash.match(/^#comment-(\d+)$/);
    return m ? Number(m[1]) : null;
  })();
  const hashLoaded = hashId !== null && comments.some((c) => c.id === hashId);
  useEffect(() => {
    if (hashId === null || !comments.length) return;
    // The comment may be on a later page (threads load oldest first): load pages until it shows up.
    if (!hashLoaded) {
      if (q.hasNextPage && !q.isFetchingNextPage) q.fetchNextPage();
      return;
    }
    requestAnimationFrame(() => document.getElementById(`comment-${hashId}`)?.scrollIntoView({ block: "center" }));
  }, [comments.length, hashId, hashLoaded, q.hasNextPage, q.isFetchingNextPage]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data) return null;
  const canModerate = data.can_moderate;

  const renderComment = (c: PasteComment, rootId: number) => {
    const mine = user?.id === c.author.id;
    return (
      <div key={c.id} id={`comment-${c.id}`} className="comment">
        <div className="comment-head">
          <Link to={`/${c.author.handle}`} className="comment-author">@{c.author.handle}</Link>
          {c.via === "claude" && <span className="comment-badge">via Claude</span>}
          {c.mentions_claude && c.via !== "claude" && (
            c.answered
              ? <span className="comment-badge comment-badge-answered">Claude replied</span>
              : <span className="comment-badge comment-badge-request" title={claudeNote}>Request for Claude</span>
          )}
          <span className="comment-meta" title={formatDate(c.created_at)}>
            {formatRelative(c.created_at)}{c.edited_at ? " · edited" : ""}
          </span>
        </div>
        {editing === c.id ? (
          <Composer
            initial={c.body}
            placeholder="Edit comment"
          claudeHint={claudeNote}
            submitLabel="Save"
            autoFocus
            pending={edit.isPending}
            onCancel={() => setEditing(null)}
            onSubmit={(body) => edit.mutateAsync({ id: c.id, body })}
          />
        ) : (
          <CommentBody body={c.body} expandInitially={c.id === hashId} />
        )}
        {user && editing !== c.id && (
          <div className="comment-actions">
            {data.can_comment && (
              <button type="button" onClick={() => setReplyTo(rootId)}>Reply</button>
            )}
            {mine && <button type="button" onClick={() => setEditing(c.id)}>Edit</button>}
            {(mine || canModerate) && (
              <button
                type="button"
                onClick={() => { if (confirm(c.parent_id === null ? "Delete this comment and its replies?" : "Delete this reply?")) remove.mutate(c.id); }}
              >
                Delete
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderThread = ({ root, replies }: { root: PasteComment; replies: PasteComment[] }) => (
    <li key={root.id} className="pp-card comment-thread">
      {renderComment(root, root.id)}
      {replies.length > 0 && <div className="comment-replies">{replies.map((r) => renderComment(r, root.id))}</div>}
      {replyTo === root.id && (
        <div className="comment-replies">
          <Composer
            placeholder="Reply…"
            claudeHint={claudeNote}
            submitLabel="Reply"
            autoFocus
            pending={add.isPending}
            onCancel={() => setReplyTo(null)}
            onSubmit={(body) => add.mutateAsync({ body, parent: root.id })}
          />
        </div>
      )}
    </li>
  );

  return (
    <section className="comments" aria-labelledby="comments-title">
      <h2 id="comments-title" className="comments-title">
        Comments{data.comment_count > 0 && <span className="comments-count">{data.comment_count}</span>}
      </h2>

      {threads.length > 0 ? (
        <>
          <ul className="comment-list">{threads.map(renderThread)}</ul>
          <LoadMore
            label="Load more comments"
            hasNextPage={q.hasNextPage}
            isFetchingNextPage={q.isFetchingNextPage}
            fetchNextPage={q.fetchNextPage}
          />
        </>
      ) : (
        <p className="comment-meta" style={{ margin: 0 }}>No comments yet.</p>
      )}

      {data.can_comment ? (
        <Composer
          placeholder="Add a comment… mention @claude to ask Claude to do something"
          claudeHint={claudeNote}
          pending={add.isPending && replyTo === null}
          onSubmit={(body) => add.mutateAsync({ body })}
        />
      ) : !user ? (
        <p className="comment-meta" style={{ margin: 0 }}>
          <Link to="/login" style={{ color: "var(--color-blue)" }}>Sign in</Link> to comment.
        </p>
      ) : null}
    </section>
  );
}
