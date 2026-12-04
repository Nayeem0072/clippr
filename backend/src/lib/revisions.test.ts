import { describe, it, expect, beforeAll } from "bun:test";
import { db } from "../db/client.js";
import { call, signupWithToken, tool, uid, type Json } from "../test/helpers.js";
import { MAX_REVISIONS } from "./revisions.js";

let ann: Awaited<ReturnType<typeof signupWithToken>>;
let ben: Awaited<ReturnType<typeof signupWithToken>>;
let cat: Awaited<ReturnType<typeof signupWithToken>>;

beforeAll(async () => {
  ann = await signupWithToken("ann");
  ben = await signupWithToken("ben");
  cat = await signupWithToken("cat");
});

/** Make every revision of a paste look older, so the next save isn't folded into it. */
async function age(slug: string, seconds = 3600) {
  await db
    .prepare("UPDATE document_revisions SET created_at = created_at - ? WHERE document_id = (SELECT id FROM documents WHERE slug = ?)")
    .run(seconds, slug);
}

async function create(token: string, body: Json) {
  const r = await call("POST", "/api/documents", body, token);
  expect(r.status).toBe(201);
  return r.data.slug as string;
}

async function edit(token: string, slug: string, body: Json) {
  const r = await call("PATCH", `/api/documents/${slug}`, body, token);
  expect(r.status).toBe(200);
  return r.data.doc as Json;
}

const history = (slug: string, token?: string) => call("GET", `/api/documents/${slug}/revisions`, undefined, token);

describe("paste history (REST)", () => {
  it("records creation and each edit, newest first, with a diff", async () => {
    const slug = await create(ann.token, { title: "Notes", content: "one\ntwo\nthree" });
    await age(slug);
    await edit(ann.token, slug, { content: "one\nTWO\nthree" });
    await age(slug);
    await edit(ann.token, slug, { title: "Notes v2" });

    const h = await history(slug, ann.token);
    expect(h.status).toBe(200);
    expect(h.data.revisions).toHaveLength(3);
    expect(h.data.revisions.map((r: Json) => r.title)).toEqual(["Notes v2", "Notes", "Notes"]);
    expect(h.data.revisions[0].current).toBe(true);
    expect(h.data.revisions[0].editor.handle).toBe(ann.user.handle);
    expect(h.data.can_restore).toBe(true);

    const mid = h.data.revisions[1].version;
    const one = await call("GET", `/api/documents/${slug}/revisions/${mid}`, undefined, ann.token);
    expect(one.data.revision.content).toBe("one\nTWO\nthree");
    expect(one.data.diff).toMatchObject({ added: 1, removed: 1, truncated: false });
    const latest = await call("GET", `/api/documents/${slug}/revisions/${h.data.revisions[0].version}`, undefined, ann.token);
    expect(latest.data.diff.title_changed).toEqual({ from: "Notes", to: "Notes v2" });
    expect(latest.data.diff.hunks).toEqual([]);

    // compare against an explicit version
    const first = h.data.revisions[2].version;
    const vs = await call("GET", `/api/documents/${slug}/revisions/${h.data.revisions[0].version}?against=${first}`, undefined, ann.token);
    expect(vs.data.against).toBe(first);
    expect(vs.data.diff.added).toBe(1);
    expect((await call("GET", `/api/documents/${slug}/revisions/${h.data.revisions[0].version}?against=1`, undefined, ann.token)).status).toBe(404);
    expect((await call("GET", `/api/documents/${slug}/revisions/123`, undefined, ann.token)).status).toBe(404);
  });

  it("folds quick saves by the same person into one version", async () => {
    const slug = await create(ann.token, { title: "Burst", content: "a" });
    await edit(ann.token, slug, { content: "ab" });
    await edit(ann.token, slug, { content: "abc" });
    await edit(ann.token, slug, { content: "abcd" });
    const revs = (await history(slug, ann.token)).data.revisions;
    // creation stays; the three quick edits become one
    expect(revs).toHaveLength(2);
    const top = await call("GET", `/api/documents/${slug}/revisions/${revs[0].version}`, undefined, ann.token);
    expect(top.data.revision.content).toBe("abcd");
  });

  it("doesn't record privacy-only changes", async () => {
    const slug = await create(ann.token, { title: "P", content: "x" });
    await edit(ann.token, slug, { privacy: "private" });
    expect((await history(slug, ann.token)).data.revisions).toHaveLength(1);
  });

  it("records checklist ticks, and keeps a baseline for pastes older than history", async () => {
    const slug = await create(ann.token, { title: "Todo", language: "checklist", content: "- [ ] a\n- [ ] b" });
    // simulate a paste from before history existed
    await db.prepare("DELETE FROM document_revisions WHERE document_id = (SELECT id FROM documents WHERE slug = ?)").run(slug);
    const tick = await call("POST", `/api/documents/${slug}/check`, { index: 0, checked: true, text: "a" }, ann.token);
    expect(tick.status).toBe(200);
    const revs = (await history(slug, ann.token)).data.revisions;
    expect(revs).toHaveLength(2);
    expect(revs[1].editor).toBeNull(); // baseline
    const d = await call("GET", `/api/documents/${slug}/revisions/${revs[0].version}`, undefined, ann.token);
    expect(d.data.diff.hunks[0].lines.filter((l: Json) => l.type !== "ctx").map((l: Json) => l.text)).toEqual(["- [ ] a", "- [x] a"]);
  });

  it("diffs diagrams by their labels", async () => {
    const scene = (label: string) =>
      JSON.stringify({ type: "excalidraw", version: 2, elements: [{ id: "t", type: "text", text: label, x: 0, y: 0 }], appState: {}, files: {} });
    const slug = await create(ann.token, { title: "D", language: "diagram", content: scene("API") });
    await age(slug);
    await edit(ann.token, slug, { content: scene("Gateway") });
    const revs = (await history(slug, ann.token)).data.revisions;
    const d = await call("GET", `/api/documents/${slug}/revisions/${revs[0].version}`, undefined, ann.token);
    expect(d.data.diff.hunks[0].lines.map((l: Json) => `${l.type}:${l.text}`)).toEqual(["del:API", "add:Gateway"]);
  });

  it("diffs sheets row by row", async () => {
    const sheet = (qty: string) => JSON.stringify({ type: "clippr-sheet", version: 1, header: true, rows: [["Item", "Qty"], ["Bolts", qty]] });
    const slug = await create(ann.token, { title: "S", language: "sheet", content: sheet("4") });
    await age(slug);
    await edit(ann.token, slug, { content: sheet("=2*3") });
    const revs = (await history(slug, ann.token)).data.revisions;
    const d = await call("GET", `/api/documents/${slug}/revisions/${revs[0].version}`, undefined, ann.token);
    expect(d.data.diff.hunks[0].lines.filter((l: Json) => l.type !== "ctx").map((l: Json) => `${l.type}:${l.text}`)).toEqual([
      "del:Bolts\t4",
      "add:Bolts\t=2*3",
    ]);
  });

  it("keeps only the newest versions", async () => {
    const slug = await create(ann.token, { title: "Many", content: "0" });
    for (let i = 1; i <= MAX_REVISIONS + 3; i++) {
      await age(slug);
      await edit(ann.token, slug, { content: String(i) });
    }
    const revs = (await history(slug, ann.token)).data.revisions;
    expect(revs).toHaveLength(MAX_REVISIONS);
    expect(revs[revs.length - 1].title).toBe("Many");
  });

  it("only people who can view the paste see its history", async () => {
    const slug = await create(ann.token, { title: "Secret", content: "x", privacy: "private" });
    expect((await history(slug, ben.token)).status).toBe(403);
    expect((await history(slug)).status).toBe(403);
    const pub = await create(ann.token, { title: "Open", content: "x" });
    const h = await history(pub);
    expect(h.status).toBe(200);
    expect(h.data.can_restore).toBe(false);
    expect((await history("nope-nope")).status).toBe(404);
  });

  it("restores an old version as a new version; editors only, with 409 checks", async () => {
    const slug = await create(ann.token, { title: "R", content: "good" });
    await age(slug);
    const bad = await edit(ann.token, slug, { content: "oops" });
    const revs = (await history(slug, ann.token)).data.revisions;
    const good = revs[1].version;

    expect((await call("POST", `/api/documents/${slug}/revisions/${good}/restore`, {}, ben.token)).status).toBe(403);
    expect((await call("POST", `/api/documents/${slug}/revisions/${good}/restore`, { expected_updated_at: bad.updated_at - 1 }, ann.token)).status).toBe(409);
    const r = await call("POST", `/api/documents/${slug}/revisions/${good}/restore`, { expected_updated_at: bad.updated_at }, ann.token);
    expect(r.status).toBe(200);
    expect(r.data.doc.content).toBe("good");
    expect(r.data.doc.updated_at).toBeGreaterThan(bad.updated_at);
    // the bad version is still in history
    const after = (await history(slug, ann.token)).data.revisions;
    expect(after.some((x: Json) => x.version === bad.updated_at)).toBe(true);
    expect((await call("POST", `/api/documents/${slug}/revisions/42/restore`, {}, ann.token)).status).toBe(404);
  });

  it("group members can restore group pastes; their edits are attributed", async () => {
    const gslug = `hist-${uid()}`;
    const g = await call("POST", "/api/groups", { name: "Hist", slug: gslug }, ann.token);
    const inv = await call("POST", `/api/groups/${gslug}/invites`, { max_uses: 1 }, ann.token);
    await call("POST", `/api/groups/join/${inv.data.code}`, undefined, ben.token);
    const slug = await create(ann.token, { title: "Team", content: "v1", privacy: "group", group_id: g.data.group.id });
    await edit(ben.token, slug, { content: "v2" });
    const revs = (await history(slug, ben.token)).data.revisions;
    expect(revs.map((r: Json) => r.editor.handle)).toEqual([ben.user.handle, ann.user.handle]);
    const r = await call("POST", `/api/documents/${slug}/revisions/${revs[1].version}/restore`, {}, ben.token);
    expect(r.status).toBe(200);
    expect(r.data.doc.content).toBe("v1");
    expect((await history(slug, cat.token)).status).toBe(403);
  });
});

describe("paste history (MCP)", () => {
  it("lists history, diffs since a date, and restores", async () => {
    const slug = await create(cat.token, { title: "Plan", content: "- [ ] a\n- [ ] b", language: "checklist", privacy: "private" });
    await age(slug, 86400 * 3);
    // backdate the creation so "since 2 days ago" lands after it
    await db.prepare("UPDATE document_revisions SET version = version - 86400 * 3 WHERE document_id = (SELECT id FROM documents WHERE slug = ?)").run(slug);
    await db.prepare("UPDATE documents SET created_at = created_at - 86400 * 3 WHERE slug = ?").run(slug);
    await call("POST", `/api/documents/${slug}/check`, { index: 1, checked: true, text: "b" }, cat.token);

    const h = await tool(cat.pat, "paste_history", { slug });
    expect(h.text).toContain("History of \"Plan\"");
    expect(h.text).toContain("(current)");

    const d = await tool(cat.pat, "diff_paste", { slug, days: 2 });
    expect(d.text).toContain("1 line added, 1 removed.");
    expect(d.text).toContain("-- [ ] b\n+- [x] b");

    const since = await tool(cat.pat, "diff_paste", { slug, since: new Date(Date.now() - 86400 * 2000).toISOString().slice(0, 10) });
    expect(since.text).toContain("1 line added, 1 removed.");
    expect((await tool(cat.pat, "diff_paste", { slug, since: "not a date" })).isError).toBe(true);
    expect((await tool(cat.pat, "diff_paste", { slug })).text).toContain("+- [x] b");

    // a paste created after `since` diffs from empty
    const fresh = await create(cat.token, { title: "Fresh", content: "hello" });
    const fd = await tool(cat.pat, "diff_paste", { slug: fresh, days: 1 });
    expect(fd.text).toContain("before the paste existed");
    expect(fd.text).toContain("+hello");
    expect((await tool(cat.pat, "diff_paste", { slug: fresh })).text).toContain("no earlier version");

    const versions = [...h.text.matchAll(/version (\d+)/g)].map((m) => Number(m[1]));
    const oldest = versions[versions.length - 1];
    expect((await tool(ann.pat, "restore_paste_version", { slug, version: oldest })).isError).toBe(true);
    const r = await tool(cat.pat, "restore_paste_version", { slug, version: oldest });
    expect(r.isError).toBe(false);
    expect((await call("GET", `/api/documents/${slug}`, undefined, cat.token)).data.doc.content).toBe("- [ ] a\n- [ ] b");
    expect((await tool(ann.pat, "paste_history", { slug })).isError).toBe(true);
  });
});
