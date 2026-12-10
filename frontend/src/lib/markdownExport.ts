// Export helpers for Markdown pastes: PDF (the browser's print dialog → Save as PDF) and Word (.docx).

import { renderMarkdown } from "../components/markdown/MarkdownView";
import { nativeFileBridge, saveBlob, safeFileName } from "./saveFile";

const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Saves the paste as a Word document. The converter (and the docx package) load on first use. */
export async function downloadMarkdownDocx(content: string, title: string) {
  const { markdownToDocxBlob } = await import("./markdownDocx");
  const blob = await markdownToDocxBlob(content, title || "Untitled");
  await saveBlob(new Blob([blob], { type: DOCX_TYPE }), `${safeFileName(title, "document")}.docx`);
}

/** The Android app's WebView can't print, so PDF export is offered in browsers only. */
export const canPrintPdf = (bridge = nativeFileBridge()) => !bridge && typeof window !== "undefined" && typeof window.print === "function";

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Light, self-contained print styles (the app's theme variables don't reach the print frame). */
const PRINT_CSS = `
@page { margin: 18mm 16mm; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font: 11pt/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #1f2328; }
h1, h2, h3, h4, h5, h6 { line-height: 1.3; margin: 1.4em 0 0.5em; break-after: avoid; page-break-after: avoid; }
h1 { font-size: 22pt; border-bottom: 1px solid #d8dee4; padding-bottom: 0.25em; }
h2 { font-size: 16pt; border-bottom: 1px solid #d8dee4; padding-bottom: 0.2em; }
h3 { font-size: 13pt; }
body > :first-child { margin-top: 0; }
p, ul, ol, blockquote, pre, .md-table-wrap { margin: 0.6em 0; }
ul, ol { padding-left: 1.6em; }
li { margin: 0.2em 0; }
li input[type="checkbox"] { margin: 0 0.4em 0 -1.3em; vertical-align: middle; }
li:has(> input[type="checkbox"]) { list-style: none; }
a { color: #0969da; text-decoration: underline; }
blockquote { margin-left: 0; padding: 0.2em 1em; border-left: 3px solid #d0d7de; color: #57606a; }
code { font: 9.5pt/1.5 "JetBrains Mono", Consolas, Menlo, monospace; background: #f3f4f6; border-radius: 4px; padding: 0.1em 0.35em; }
pre { background: #f6f8fa; border: 1px solid #d8dee4; border-radius: 6px; padding: 0.8em 1em; white-space: pre-wrap; overflow-wrap: anywhere; break-inside: avoid; }
pre code { background: none; padding: 0; }
table { border-collapse: collapse; width: 100%; }
th, td { border: 1px solid #d0d7de; padding: 0.35em 0.6em; text-align: left; vertical-align: top; }
th { background: #f3f4f6; }
tr { break-inside: avoid; }
hr { border: none; border-top: 1px solid #d0d7de; margin: 1.2em 0; }
img { max-width: 100%; }
`;

/** The standalone HTML that gets printed. */
export function markdownPrintHtml(content: string, title: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(title || "Untitled")}</title><style>${PRINT_CSS}</style></head><body>${renderMarkdown(content)}</body></html>`;
}

/**
 * Opens the print dialog for the rendered paste, where the user picks "Save as PDF".
 * Prints from a hidden iframe so the app's own page and styles aren't part of it.
 */
export function printMarkdownPdf(content: string, title: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none;";
    // Browsers name the PDF after the page title, so show the paste's title while printing.
    const pageTitle = document.title;
    let done = false;
    const cleanup = () => {
      if (done) return;
      done = true;
      document.title = pageTitle;
      frame.remove();
    };
    frame.onload = () => {
      const win = frame.contentWindow;
      if (!win) {
        cleanup();
        reject(new Error("print frame failed to load"));
        return;
      }
      win.addEventListener("afterprint", () => setTimeout(cleanup, 0));
      document.title = title || "Untitled";
      try {
        win.focus();
        win.print();
        resolve();
      } catch (e) {
        cleanup();
        reject(e);
        return;
      }
      // Some browsers never send afterprint for a frame; don't leave it around for long.
      setTimeout(cleanup, 60_000);
    };
    frame.srcdoc = markdownPrintHtml(content, title);
    document.body.appendChild(frame);
  });
}
