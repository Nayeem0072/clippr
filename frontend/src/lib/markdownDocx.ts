// Markdown → Word (.docx). Walks marked's tokens and builds a document with the `docx` package.
// This module is only loaded with import() (lib/markdownExport.ts), so docx stays out of the main bundle.

import { marked, type Token, type Tokens } from "marked";
import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type IRunOptions,
  type ParagraphChild,
} from "docx";

const MONO = "Consolas";
const CODE_FILL = "F3F3F3";
const NUMBERED = "md-numbered";
const HEADINGS = [
  HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6,
];

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };
const decode = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e: string) => ENTITIES[e]).replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)));

type Style = Pick<IRunOptions, "bold" | "italics" | "strike" | "font" | "shading">;

/** Inline tokens → runs (and links). */
function inline(tokens: Token[] | undefined, style: Style = {}): ParagraphChild[] {
  const out: ParagraphChild[] = [];
  for (const t of tokens ?? []) {
    switch (t.type) {
      case "strong":
        out.push(...inline((t as Tokens.Strong).tokens, { ...style, bold: true }));
        break;
      case "em":
        out.push(...inline((t as Tokens.Em).tokens, { ...style, italics: true }));
        break;
      case "del":
        out.push(...inline((t as Tokens.Del).tokens, { ...style, strike: true }));
        break;
      case "codespan":
        out.push(new TextRun({ ...style, text: decode((t as Tokens.Codespan).text), font: MONO, shading: { type: ShadingType.CLEAR, fill: CODE_FILL, color: "auto" } }));
        break;
      case "br":
        out.push(new TextRun({ text: "", break: 1 }));
        break;
      case "link": {
        const l = t as Tokens.Link;
        // The label as plain text in the Hyperlink character style (blue, underlined).
        const label = l.tokens?.length ? flatText(l.tokens).join("") : l.href;
        const children = [new TextRun({ ...style, text: label, style: "Hyperlink" })];
        out.push(new ExternalHyperlink({ link: l.href, children }));
        break;
      }
      case "image": {
        const img = t as Tokens.Image;
        const label = img.text || "image";
        out.push(new ExternalHyperlink({ link: img.href, children: [new TextRun({ ...style, text: `[${label}]`, style: "Hyperlink" })] }));
        break;
      }
      case "text": {
        const tt = t as Tokens.Text;
        if (tt.tokens?.length) out.push(...inline(tt.tokens, style));
        else out.push(...textRuns(decode(tt.text), style));
        break;
      }
      case "escape":
        out.push(new TextRun({ ...style, text: decode((t as Tokens.Escape).text) }));
        break;
      case "html":
        // Raw HTML isn't rendered; keep any text inside it.
        if (t.raw.replace(/<[^>]*>/g, "").trim()) out.push(new TextRun({ ...style, text: decode(t.raw.replace(/<[^>]*>/g, "")) }));
        break;
      default:
        if ("text" in t && typeof t.text === "string") out.push(new TextRun({ ...style, text: decode(t.text) }));
    }
  }
  return out;
}

/** Text with soft line breaks kept as Word line breaks. */
function textRuns(text: string, style: Style): TextRun[] {
  return text.split("\n").map((line, i) => new TextRun({ ...style, text: line, ...(i > 0 ? { break: 1 } : {}) }));
}

/** Plain text of inline tokens (for link labels). */
function flatText(tokens: Token[]): string[] {
  return tokens.map((t) => ("tokens" in t && t.tokens ? flatText(t.tokens as Token[]).join("") : decode("text" in t ? String(t.text) : t.raw)));
}

interface Ctx {
  /** Nesting depth for lists. */
  level: number;
  /** Left indent (twips) added by enclosing blockquotes. */
  indent: number;
  /** A counter so each ordered list restarts at 1. */
  lists: { n: number };
}

const QUOTE_BORDER = { left: { style: BorderStyle.SINGLE, size: 18, color: "BBBBBB", space: 8 } };

function blocks(tokens: Token[], ctx: Ctx): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];
  const quoted = ctx.indent > 0 ? { indent: { left: ctx.indent }, border: QUOTE_BORDER } : {};
  for (const t of tokens) {
    switch (t.type) {
      case "heading": {
        const h = t as Tokens.Heading;
        out.push(new Paragraph({ heading: HEADINGS[h.depth - 1], children: inline(h.tokens), ...quoted }));
        break;
      }
      case "paragraph":
        out.push(new Paragraph({ children: inline((t as Tokens.Paragraph).tokens), spacing: { after: 160 }, ...quoted }));
        break;
      case "text": {
        const tt = t as Tokens.Text;
        out.push(new Paragraph({ children: tt.tokens ? inline(tt.tokens) : textRuns(decode(tt.text), {}), ...quoted }));
        break;
      }
      case "code": {
        const lines = (t as Tokens.Code).text.split("\n");
        lines.forEach((line, i) =>
          out.push(
            new Paragraph({
              children: [new TextRun({ text: line || " ", font: MONO, size: 19 })],
              shading: { type: ShadingType.CLEAR, fill: CODE_FILL, color: "auto" },
              spacing: { before: 0, after: i === lines.length - 1 ? 160 : 0, line: 260 },
              indent: { left: ctx.indent + 120, right: 120 },
            }),
          ),
        );
        break;
      }
      case "blockquote":
        out.push(...blocks((t as Tokens.Blockquote).tokens, { ...ctx, indent: ctx.indent + 360 }));
        break;
      case "list":
        out.push(...list(t as Tokens.List, ctx));
        break;
      case "table":
        out.push(table(t as Tokens.Table), new Paragraph({ children: [] }));
        break;
      case "hr":
        out.push(new Paragraph({ children: [], border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "BBBBBB", space: 1 } }, spacing: { after: 160 } }));
        break;
      case "html": {
        const text = decode(t.raw.replace(/<[^>]*>/g, "")).trim();
        if (text) out.push(new Paragraph({ children: [new TextRun(text)], ...quoted }));
        break;
      }
      // "space" and link definitions add nothing.
    }
  }
  return out;
}

function list(l: Tokens.List, ctx: Ctx): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];
  const instance = ++ctx.lists.n;
  const level = Math.min(ctx.level, 8);
  for (const item of l.items) {
    let first = true;
    for (const t of item.tokens) {
      if (t.type === "list") {
        out.push(...list(t as Tokens.List, { ...ctx, level: ctx.level + 1 }));
        continue;
      }
      if (t.type === "checkbox") continue; // marked ≥ 16 adds the box as its own token; item.task says it all
      const children: ParagraphChild[] =
        t.type === "text" || t.type === "paragraph"
          ? inline((t as Tokens.Text).tokens ?? [{ type: "text", raw: t.raw, text: (t as Tokens.Text).text }] as Token[])
          : [];
      if (!children.length && t.type !== "text" && t.type !== "paragraph") {
        out.push(...blocks([t], ctx));
        continue;
      }
      if (first && item.task) children.unshift(new TextRun({ text: item.checked ? "☑ " : "☐ " }));
      const marker = first && !item.task
        ? l.ordered
          ? { numbering: { reference: NUMBERED, level, instance } }
          : { bullet: { level } }
        : { indent: { left: 720 * (level + 1) + ctx.indent } };
      out.push(new Paragraph({ children, ...marker, ...(first && ctx.indent ? { indent: { left: 720 * (level + 1) + ctx.indent, hanging: 360 } } : {}) }));
      first = false;
    }
  }
  return out;
}

function table(t: Tokens.Table): Table {
  const align = (a: "left" | "right" | "center" | null) =>
    a === "center" ? AlignmentType.CENTER : a === "right" ? AlignmentType.RIGHT : AlignmentType.LEFT;
  const cell = (c: Tokens.TableCell, i: number, header: boolean) =>
    new TableCell({
      children: [new Paragraph({ alignment: align(t.align[i]), children: inline(c.tokens, header ? { bold: true } : {}) })],
      shading: header ? { type: ShadingType.CLEAR, fill: "EDEDED", color: "auto" } : undefined,
      margins: { top: 60, bottom: 60, left: 100, right: 100 },
    });
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({ tableHeader: true, children: t.header.map((c, i) => cell(c, i, true)) }),
      ...t.rows.map((r) => new TableRow({ children: r.map((c, i) => cell(c, i, false)) })),
    ],
  });
}

/** Builds the Word document for a Markdown paste. */
export function markdownToDocx(markdown: string, title: string): Document {
  const tokens = marked.lexer(markdown, { gfm: true });
  return new Document({
    title,
    creator: "Clippr",
    styles: {
      default: { document: { run: { font: "Calibri", size: 22 } } },
      characterStyles: [{ id: "Hyperlink", name: "Hyperlink", basedOn: "DefaultParagraphFont", run: { color: "0563C1", underline: {} } }],
    },
    numbering: {
      config: [
        {
          reference: NUMBERED,
          levels: Array.from({ length: 9 }, (_, i) => ({
            level: i,
            format: [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN][i % 3],
            text: `%${i + 1}.`,
            alignment: AlignmentType.START,
            style: { paragraph: { indent: { left: 720 * (i + 1), hanging: 360 } } },
          })),
        },
      ],
    },
    sections: [{ children: blocks(tokens, { level: 0, indent: 0, lists: { n: 0 } }) }],
  });
}

export async function markdownToDocxBlob(markdown: string, title: string): Promise<Blob> {
  return Packer.toBlob(markdownToDocx(markdown, title));
}
