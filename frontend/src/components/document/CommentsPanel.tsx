import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { commentsApi, type PasteComment } from "../../api/comments";
import { useAuth } from "../../hooks/useAuth";
import { Button } from "../ui/Button";
import { useToast } from "../ui/Toast";
import { formatDate, formatRelative } from "../../lib/utils";
import { askClaudePrompt, askClaudeUrl } from "../../lib/askClaude";
import { copyText } from "../../lib/clipboard";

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

function Composer({
  onSubmit,
  pending,
  placeholder,
  autoFocus,
  onCancel,
  initial = "",
  submitLabel = "Comment",
}: {
  onSubmit: (body: string) => Promise<unknown>;
  pending: boolean;
  placeholder: string;
  autoFocus?: boolean;
  onCancel?: () => void;
  initial?: string;
  submitLabel?: string;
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
      <div className="comment-composer-actions">
        {onCancel && <Button variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>}
        <Button size="sm" loading={pending} disabled={!body.trim()} onClick={submit}>{submitLabel}</Button>
      </div>
    </div>
  );
}

/** Comment threads under a paste. Mention @claude to leave a request Claude picks up over MCP. */
export function CommentsPanel({ slug, title }: { slug: string; title: string }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [replyTo, setReplyTo] = useState<number | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [showResolved, setShowResolved] = useState(false);

  const { data } = useQuery({
    queryKey: ["comments", slug],
    queryFn: () => commentsApi.list(slug),
    refetchInterval: 15_000,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["comments", slug] });
  const onError = (err: any) => toast(err?.message ?? "Something went wrong", "error");

  const add = useMutation({
    mutationFn: ({ body, parent }: { body: string; parent?: number }) => commentsApi.add(slug, body, parent),
    onSuccess: () => { setReplyTo(null); refresh(); },
    onError,
  });
  const edit = useMutation({
    mutationFn: ({ id, body }: { id: number; body: string }) => commentsApi.edit(id, body),
    onSuccess: () => { setEditing(null); refresh(); },
    onError,
  });
  const resolve = useMutation({
    mutationFn: ({ id, resolved }: { id: number; resolved: boolean }) => commentsApi.resolve(id, resolved),
    onSuccess: refresh,
    onError,
  });
  const remove = useMutation({ mutationFn: (id: number) => commentsApi.remove(id), onSuccess: refresh, onError });

  const comments = data?.comments ?? [];
  const threads = useMemo(() => {
    const roots = comments.filter((c) => c.parent_id === null);
    return roots.map((r) => ({ root: r, replies: comments.filter((c) => c.parent_id === r.id) }));
  }, [comments]);
  const open = threads.filter((t) => !t.root.resolved_at);
  const resolved = threads.filter((t) => t.root.resolved_at);

  // Scroll to #comment-<id> when arriving from a notification.
  useEffect(() => {
    const m = window.location.hash.match(/^#comment-(\d+)$/);
    if (!m || !comments.length) return;
    const id = Number(m[1]);
    if (resolved.some((t) => t.root.id === id || t.replies.some((r) => r.id === id))) setShowResolved(true);
    requestAnimationFrame(() => document.getElementById(`comment-${id}`)?.scrollIntoView({ block: "center" }));
  }, [comments.length]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data) return null;
  const canModerate = data.can_moderate;

  /** Open a new claude.ai chat with this request typed in; the user's own Claude handles it. */
  const askClaude = (c: PasteComment) => {
    const prompt = askClaudePrompt({ site: window.location.origin, slug, title, commentId: c.id });
    // Open first, while we're still in the click: browsers block popups opened after an await.
    window.open(askClaudeUrl(prompt), "_blank", "noopener,noreferrer");
    copyText(prompt).then(
      () => toast("Opened Claude. The request is also on your clipboard if it isn't filled in.", "success"),
      () => {},
    );
  };

  const renderComment = (c: PasteComment, rootId: number, threadOpen: boolean) => {
    const mine = user?.id === c.author.id;
    // Whoever may act on the paste can hand a request to their own Claude.
    const canAsk = !!user && c.mentions_claude && c.via !== "claude" && threadOpen && (mine || canModerate);
    return (
      <div key={c.id} id={`comment-${c.id}`} className="comment">
        <div className="comment-head">
          <Link to={`/${c.author.handle}`} className="comment-author">@{c.author.handle}</Link>
          {c.via === "claude" && <span className="comment-badge">via Claude</span>}
          {c.mentions_claude && c.via !== "claude" && <span className="comment-badge comment-badge-request">Request for Claude</span>}
          <span className="comment-meta" title={formatDate(c.created_at)}>
            {formatRelative(c.created_at)}{c.edited_at ? " · edited" : ""}
          </span>
        </div>
        {editing === c.id ? (
          <Composer
            initial={c.body}
            placeholder="Edit comment"
            submitLabel="Save"
            autoFocus
            pending={edit.isPending}
            onCancel={() => setEditing(null)}
            onSubmit={(body) => edit.mutateAsync({ id: c.id, body })}
          />
        ) : (
          <p className="comment-body">{renderBody(c.body)}</p>
        )}
        {user && editing !== c.id && (
          <div className="comment-actions">
            {canAsk && (
              <button type="button" className="comment-ask-claude" onClick={() => askClaude(c)}>
                Ask Claude ↗
              </button>
            )}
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

  const renderThread = ({ root, replies }: { root: PasteComment; replies: PasteComment[] }) => {
    const canResolve = !!user && (canModerate || user.id === root.author.id);
    return (
      <li key={root.id} className={`pp-card comment-thread${root.resolved_at ? " resolved" : ""}`}>
        {renderComment(root, root.id, !root.resolved_at)}
        {replies.length > 0 && <div className="comment-replies">{replies.map((r) => renderComment(r, root.id, !root.resolved_at))}</div>}
        {replyTo === root.id && (
          <div className="comment-replies">
            <Composer
              placeholder="Reply…"
              submitLabel="Reply"
              autoFocus
              pending={add.isPending}
              onCancel={() => setReplyTo(null)}
              onSubmit={(body) => add.mutateAsync({ body, parent: root.id })}
            />
          </div>
        )}
        {(canResolve || root.resolved_at) && (
          <div className="comment-thread-foot">
            {root.resolved_at && (
              <span className="comment-meta">Resolved{root.resolved_by ? ` by @${root.resolved_by}` : ""}</span>
            )}
            {canResolve && (
              <button
                type="button"
                className="comment-resolve"
                onClick={() => resolve.mutate({ id: root.id, resolved: !root.resolved_at })}
              >
                {root.resolved_at ? "Reopen" : "Resolve"}
              </button>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <section className="comments" aria-labelledby="comments-title">
      <h2 id="comments-title" className="comments-title">
        Comments{open.length > 0 && <span className="comments-count">{open.length}</span>}
      </h2>

      {open.length > 0 && <ul className="comment-list">{open.map(renderThread)}</ul>}
      {open.length === 0 && resolved.length === 0 && (
        <p className="comment-meta" style={{ margin: 0 }}>No comments yet.</p>
      )}

      {resolved.length > 0 && (
        <>
          <button type="button" className="comment-toggle" onClick={() => setShowResolved((s) => !s)} aria-expanded={showResolved}>
            {showResolved ? "Hide" : "Show"} {resolved.length} resolved
          </button>
          {showResolved && <ul className="comment-list">{resolved.map(renderThread)}</ul>}
        </>
      )}

      {data.can_comment ? (
        <Composer
          placeholder="Add a comment… mention @claude to ask Claude to do something"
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
