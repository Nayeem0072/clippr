import { describe, it, expect } from "bun:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Packer } from "docx";
import { markdownToDocx } from "./markdownDocx";

/** Builds the .docx and returns word/document.xml (unzipped with the system's unzip). */
async function documentXml(md: string): Promise<string> {
  const buf = await Packer.toBuffer(markdownToDocx(md, "Test"));
  const dir = mkdtempSync(join(tmpdir(), "md-docx-"));
  try {
    const file = join(dir, "t.docx");
    writeFileSync(file, buf);
    const r = Bun.spawnSync(["unzip", "-p", file, "word/document.xml"]);
    return r.stdout.toString();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const SAMPLE = `# Title

Some **bold**, _italic_, ~~gone~~ and \`code\` with a [link](https://example.com) & more.

- one
- two
  - nested

1. first
2. second

- [x] done
- [ ] todo

> quoted text

\`\`\`ts
const a = 1 < 2;
\`\`\`

| Name | Qty |
| --- | ---: |
| Apple | 3 |

---
`;

describe("markdownToDocx", () => {
  it("writes headings, inline styles, links, lists, quotes, code and tables", async () => {
    const xml = await documentXml(SAMPLE);
    expect(xml).toContain('w:val="Heading1"');
    expect(xml).toContain(">Title<");
    expect(xml).toMatch(/<w:b\/>.*?>bold</);
    expect(xml).toMatch(/<w:i\/>.*?>italic</);
    expect(xml).toMatch(/<w:strike\/>.*?>gone</);
    expect(xml).toContain('w:ascii="Consolas"');
    expect(xml).toContain("<w:hyperlink");
    expect(xml).toContain(">link<");
    expect(xml).toContain("&amp; more");
    expect(xml).toContain("<w:numPr>");
    expect(xml).toContain("☑ ");
    expect(xml).toContain("☐ ");
    expect(xml).toContain(">quoted text<");
    expect(xml).toContain("const a = 1 &lt; 2;");
    expect(xml).toContain("<w:tbl>");
    expect(xml).toContain(">Apple<");
    // No raw Markdown or HTML entities leak through.
    expect(xml).not.toContain("**");
    expect(xml).not.toContain("&amp;lt;");
  });

  it("handles an empty paste", async () => {
    const xml = await documentXml("");
    expect(xml).toContain("<w:body>");
  });
});
