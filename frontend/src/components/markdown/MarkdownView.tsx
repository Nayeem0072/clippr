import { Fragment, useMemo } from "react";
import { marked } from "marked";
import DOMPurify from "dompurify";
import { wrapTables } from "../../lib/markdown";
import { embedSegments } from "../../lib/pasteEmbeds";
import { PasteEmbed } from "./PasteEmbed";

export function renderMarkdown(content: string): string {
  return wrapTables(DOMPurify.sanitize(marked.parse(content) as string));
}

function Html({ md }: { md: string }) {
  const html = useMemo(() => renderMarkdown(md), [md]);
  return <div className="md-body md-run" dangerouslySetInnerHTML={{ __html: html }} />;
}

/**
 * Rendered Markdown. With `embeds`, a link to a paste alone on its line shows that paste as a
 * card (`PasteEmbed`); without, it stays a link. Cards sit beside the `.md-body` runs, not in
 * them, so Markdown's list and table styles don't reach the checklists and sheets they show.
 * `readOnly` cards can't be ticked.
 */
export function MarkdownView({ content, style, embeds, readOnly }: {
  content: string;
  style?: React.CSSProperties;
  embeds?: boolean;
  readOnly?: boolean;
}) {
  const segments = useMemo(
    () => (embeds ? embedSegments(content, window.location.origin) : [{ md: content }]),
    [content, embeds],
  );
  const html = useMemo(() => (segments.length === 1 && "md" in segments[0] ? renderMarkdown(content) : null), [segments, content]);
  if (html != null) {
    return <div className="md-body" style={{ color: "var(--color-ink)", ...style }} dangerouslySetInnerHTML={{ __html: html }} />;
  }
  return (
    <div className="md-doc" style={style}>
      {segments.map((s, i) => (
        <Fragment key={i}>{"embed" in s ? <PasteEmbed slug={s.embed} readOnly={readOnly} /> : <Html md={s.md} />}</Fragment>
      ))}
    </div>
  );
}
