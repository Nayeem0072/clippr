import { describe, it, expect, beforeAll } from "bun:test";
import { call, rpc, signupWithToken, slugFrom, tool, uid, type Json } from "../test/helpers.js";
import { canonicalTopic, matchTopics, renderIndex, renderOverview, topicKey, type MemoryListItem } from "../lib/memory.js";
import { FULL_INDEX_MAX } from "./tools.js";
import { db } from "../db/client.js";

let alice: Awaited<ReturnType<typeof signupWithToken>>;
let bob: Awaited<ReturnType<typeof signupWithToken>>;

beforeAll(async () => {
  alice = await signupWithToken("alice");
  bob = await signupWithToken("bob");
});

describe("MCP transport", () => {
  it("requires an API token and points clients at OAuth discovery", async () => {
    const r = await rpc(undefined, "tools/list");
    expect(r.status).toBe(401);
    expect(r.res.headers.get("www-authenticate")).toContain('resource_metadata="http://test.local/.well-known/oauth-protected-resource"');
  });

  it("rejects a browser session (JWT) — tokens only", async () => {
    expect((await rpc(alice.token, "tools/list")).status).toBe(401);
  });

  it("initializes with instructions and negotiates the protocol version", async () => {
    const r = await rpc(alice.pat, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    expect(r.status).toBe(200);
    expect(r.data.result.protocolVersion).toBe("2025-06-18");
    expect(r.data.result.serverInfo.name).toBe("clippr");
    expect(r.data.result.capabilities.tools).toBeDefined();
    expect(r.data.result.instructions).toContain("save_memory");

    const odd = await rpc(alice.pat, "initialize", { protocolVersion: "1999-01-01" });
    expect(odd.data.result.protocolVersion).toBe("2025-11-25");
  });

  it("accepts notifications with 202 and answers ping", async () => {
    const n = await call("POST", "/api/mcp", { jsonrpc: "2.0", method: "notifications/initialized" }, alice.pat);
    expect(n.status).toBe(202);
    expect((await rpc(alice.pat, "ping")).data.result).toEqual({});
  });

  it("handles batches, unknown methods and parse errors", async () => {
    const b = await call("POST", "/api/mcp", [
      { jsonrpc: "2.0", id: 1, method: "ping" },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "nope" },
    ], alice.pat);
    expect(b.data).toHaveLength(2);
    expect(b.data[1].error.code).toBe(-32601);

    const bad = await call("POST", "/api/mcp", "{not json", alice.pat);
    expect(bad.status).toBe(400);
    expect(bad.data.error.code).toBe(-32700);
  });

  it("GET is not supported (stateless server)", async () => {
    expect((await call("GET", "/api/mcp", undefined, alice.pat)).status).toBe(405);
  });

  it("lists the tools with input schemas", async () => {
    const r = await rpc(alice.pat, "tools/list");
    const names = r.data.result.tools.map((t: any) => t.name);
    for (const n of ["memory_index", "save_memory", "update_memory", "search", "read_paste", "list_collections", "list_collection", "publish_paste", "update_paste", "check_items", "add_checklist_items"]) {
      expect(names).toContain(n);
    }
    for (const t of r.data.result.tools) expect(t.inputSchema.type).toBe("object");
  });

  it("unknown tools are a JSON-RPC error", async () => {
    const r = await rpc(alice.pat, "tools/call", { name: "nope", arguments: {} });
    expect(r.data.error.code).toBe(-32602);
  });

  it("allows any origin (bearer-only endpoint)", async () => {
    const r = await call("OPTIONS", "/api/mcp", undefined, undefined, { origin: "https://claude.ai", "access-control-request-method": "POST" });
    expect(r.res.headers.get("access-control-allow-origin")).toBe("*");
  });
});

describe("memory vault", () => {
  it("creates the memory collection and index on first use", async () => {
    const { text } = await tool(alice.pat, "memory_index");
    expect(text).toContain('Memory collection: "memory"');
    expect(text).toContain("No memories yet");

    const cols = await call("GET", "/api/collections", undefined, alice.token);
    const memory = cols.data.collections.filter((c: any) => c.name === "memory");
    expect(memory).toHaveLength(1);

    // Calling again doesn't make another one.
    await tool(alice.pat, "memory_index");
    const again = await call("GET", "/api/collections", undefined, alice.token);
    expect(again.data.collections.filter((c: any) => c.name === "memory")).toHaveLength(1);
  });

  it("saves private Markdown notes and groups them by topic in the index", async () => {
    const word = `vaultword${uid()}`;
    const a = await tool(alice.pat, "save_memory", {
      title: "MCP design",
      content: `# MCP\n\nDecided on stateless JSON. ${word}`,
      topic: "projects/clippr",
      tags: ["MCP", "#design"],
      summary: "Stateless MCP over JSON",
    });
    expect(a.isError).toBe(false);
    const slugA = slugFrom(a.text);
    await tool(alice.pat, "save_memory", { title: "Rust lifetimes", content: "notes", topic: "learning" });
    await tool(alice.pat, "save_memory", { title: "Misc", content: "no topic given", topic: "" });

    const doc = await call("GET", `/api/documents/${slugA}`, undefined, alice.token);
    expect(doc.data.doc).toMatchObject({ privacy: "private", language: "markdown", title: "MCP design" });
    expect(doc.data.doc.collection.name).toBe("memory");
    // Private: other people can't open it.
    expect((await call("GET", `/api/documents/${slugA}`, undefined, bob.token)).status).toBe(403);

    const { text: index } = await tool(alice.pat, "memory_index");
    expect(index).toContain("## learning");
    expect(index).toContain("## projects");
    expect(index).toContain("### clippr");
    expect(index).toContain(`[MCP design](/docs/${slugA}) — Stateless MCP over JSON · \`#mcp\` \`#design\``);
    expect(index.indexOf("## learning")).toBeLessThan(index.indexOf("## projects"));
    expect(index.indexOf("## projects")).toBeLessThan(index.indexOf("## Uncategorized"));

    // Search scoped to the memory collection finds it; bob's search doesn't.
    const s = await tool(alice.pat, "search", { query: word, collection: "memory" });
    expect(s.text).toContain(slugA);
    expect((await tool(bob.pat, "search", { query: word })).text).toContain("No pastes match");
  });

  it("rejects bad input", async () => {
    expect((await tool(alice.pat, "save_memory", { title: "", content: "x", topic: "t" })).isError).toBe(true);
    expect((await tool(alice.pat, "save_memory", { title: "t", content: "  ", topic: "t" })).isError).toBe(true);
  });

  it("updates and appends to a memory and re-indexes", async () => {
    const saved = await tool(alice.pat, "save_memory", { title: "Plan", content: "step 1", topic: "plans" });
    const slug = slugFrom(saved.text);

    const up = await tool(alice.pat, "update_memory", { slug, append: "## Update\nstep 2", topic: "plans/q4", tags: ["roadmap"] });
    expect(up.isError).toBe(false);
    const doc = await call("GET", `/api/documents/${slug}`, undefined, alice.token);
    expect(doc.data.doc.content).toBe("step 1\n\n## Update\nstep 2");

    const { text: index } = await tool(alice.pat, "memory_index");
    expect(index).toContain("### q4");
    expect(index).toContain("`#roadmap`");

    // Title only, by URL.
    const byUrl = await tool(alice.pat, "update_memory", { slug: `https://clippr.example/docs/${slug}`, title: "Plan v2" });
    expect(byUrl.isError).toBe(false);
    expect((await tool(alice.pat, "memory_index")).text).toContain("[Plan v2]");

    expect((await tool(alice.pat, "update_memory", { slug, content: "a", append: "b" })).isError).toBe(true);
    expect((await tool(alice.pat, "update_memory", { slug })).isError).toBe(true);
  });

  it("only updates the user's own memory notes", async () => {
    const saved = await tool(alice.pat, "save_memory", { title: "Secret", content: "alice only", topic: "x" });
    const slug = slugFrom(saved.text);
    const r = await tool(bob.pat, "update_memory", { slug, content: "hijacked" });
    expect(r.isError).toBe(true);
    expect((await call("GET", `/api/documents/${slug}`, undefined, alice.token)).data.doc.content).toBe("alice only");

    // A normal paste isn't a memory, and the index can't be edited through update_memory.
    const pub = await tool(alice.pat, "publish_paste", { title: "Not memory", content: "hi" });
    expect((await tool(alice.pat, "update_memory", { slug: slugFrom(pub.text), content: "x" })).isError).toBe(true);
    const idx = await tool(alice.pat, "memory_index");
    const indexSlug = idx.text.match(/Index paste: \S+\/docs\/(\w+)/)![1];
    expect((await tool(alice.pat, "update_memory", { slug: indexSlug, content: "x" })).isError).toBe(true);
  });

  it("each user gets their own vault", async () => {
    const { text } = await tool(bob.pat, "memory_index");
    expect(text).toContain("No memories yet");
    expect(text).not.toContain("MCP design");
  });

  it("reuses an existing personal collection named memory", async () => {
    const carol = await signupWithToken("carol");
    const col = await call("POST", "/api/collections", { name: "Memory" }, carol.token);
    const pre = await call("POST", "/api/documents", { title: "Old note", content: "x", privacy: "private", collection_id: col.data.collection.id }, carol.token);
    const { text } = await tool(carol.pat, "memory_index");
    expect(text).toContain(`(id ${col.data.collection.id})`);
    expect(text).toContain(`[Old note](/docs/${pre.data.slug})`);
  });
});

describe("renderIndex", () => {
  it("renders an empty vault", () => {
    expect(renderIndex([])).toContain("_No memories yet._");
  });

  it("escapes link text", () => {
    const md = renderIndex([{ id: 1, slug: "abc", title: "a [b] c", created_at: 0, updated_at: 0, topic: null, tags: [], summary: null }]);
    expect(md).toContain("[a \\[b\\] c](/docs/abc)");
  });
});

describe("memory topics", () => {
  it("lists one topic, matching loosely, without other projects", async () => {
    const dana = await signupWithToken("dana");
    const a = await tool(dana.pat, "save_memory", { title: "SMTP retries", content: "x", topic: "projects/e-mail" });
    await tool(dana.pat, "save_memory", { title: "Templates", content: "x", topic: "projects/e-mail/templates" });
    await tool(dana.pat, "save_memory", { title: "Clippr note", content: "x", topic: "projects/clippr" });

    for (const q of ["email", "E_Mail", "projects/email", "PROJECTS/e-mail"]) {
      const { text, isError } = await tool(dana.pat, "memory_index", { topic: q });
      expect(isError).toBe(false);
      expect(text).toContain("# Memory: projects/e-mail");
      expect(text).toContain(`[SMTP retries](/docs/${slugFrom(a.text)})`);
      expect(text).toContain("[Templates]");
      expect(text).not.toContain("Clippr note");
    }
    // A sub-topic alone.
    const sub = await tool(dana.pat, "memory_index", { topic: "templates" });
    expect(sub.text).toContain("[Templates]");
    expect(sub.text).not.toContain("SMTP retries");
  });

  it("names every topic when a query matches several", async () => {
    const erin = await signupWithToken("erin");
    await tool(erin.pat, "save_memory", { title: "Work mail", content: "x", topic: "work/email" });
    await tool(erin.pat, "save_memory", { title: "Side mail", content: "x", topic: "projects/e-mail" });
    const { text } = await tool(erin.pat, "memory_index", { topic: "email" });
    expect(text).toContain("matches several topics: projects/e-mail, work/email");
    expect(text).toContain("[Work mail]");
    expect(text).toContain("[Side mail]");
  });

  it("returns the overview when no topic matches", async () => {
    const fay = await signupWithToken("fay");
    await tool(fay.pat, "save_memory", { title: "Rust", content: "x", topic: "learning/rust" });
    const { text, isError } = await tool(fay.pat, "memory_index", { topic: "golang" });
    expect(isError).toBe(false);
    expect(text).toContain('No topic matches "golang"');
    expect(text).toContain("- learning/rust — 1 note");
    // Uncategorized notes can be listed by name.
    await tool(fay.pat, "save_memory", { title: "Loose", content: "x", topic: " " });
    const unc = await tool(fay.pat, "memory_index", { topic: "uncategorized" });
    expect(unc.text).toContain("[Loose]");
    expect(unc.text).not.toContain("[Rust]");
  });

  it("returns the full index for a small vault and an overview for a large one", async () => {
    const gus = await signupWithToken("gus");
    for (let i = 0; i < FULL_INDEX_MAX; i++) {
      await tool(gus.pat, "save_memory", { title: `Note ${i}`, content: "x", topic: i % 2 ? "projects/a" : "projects/b" });
    }
    const small = await tool(gus.pat, "memory_index");
    expect(small.text).toContain("# Memory Index\n");
    expect(small.text).toContain("[Note 0]");

    await tool(gus.pat, "save_memory", { title: "One more", content: "x", topic: "learning" });
    const big = await tool(gus.pat, "memory_index");
    expect(big.text).toContain("# Memory Index (overview)");
    expect(big.text).toContain(`${FULL_INDEX_MAX + 1} notes in 3 topics`);
    expect(big.text).toContain("- projects/a — 15 notes");
    expect(big.text).not.toContain("[Note 0]");
    // The index paste itself still lists everything.
    const slug = big.text.match(/Index paste: \S+\/docs\/(\w+)/)![1];
    expect((await call("GET", `/api/documents/${slug}`, undefined, gus.token)).data.doc.content).toContain("[Note 0]");
  });

  it("files new notes under the existing spelling of a topic", async () => {
    const hal = await signupWithToken("hal");
    await tool(hal.pat, "save_memory", { title: "First", content: "x", topic: "projects/e-mail" });

    const second = await tool(hal.pat, "save_memory", { title: "Second", content: "x", topic: "Projects/Email/api" });
    expect(second.text).toContain('Filed under the existing topic "projects/e-mail/api" (you sent "Projects/Email/api")');
    // A different parent isn't merged.
    const other = await tool(hal.pat, "save_memory", { title: "Other", content: "x", topic: "work/email" });
    expect(other.text).not.toContain("Filed under");

    const third = await tool(hal.pat, "save_memory", { title: "Third", content: "x", topic: "misc" });
    const moved = await tool(hal.pat, "update_memory", { slug: slugFrom(third.text), topic: "projects/EMAIL" });
    expect(moved.text).toContain('Filed under the existing topic "projects/e-mail"');

    const { text } = await tool(hal.pat, "memory_index", { topic: "projects/e-mail" });
    for (const t of ["[First]", "[Second]", "[Third]"]) expect(text).toContain(t);
    expect(text).not.toContain("[Other]");

    // Re-spelling a note's own (only) topic isn't undone by matching itself.
    const solo = await tool(hal.pat, "save_memory", { title: "Solo", content: "x", topic: "Readme" });
    const re = await tool(hal.pat, "update_memory", { slug: slugFrom(solo.text), topic: "readme" });
    expect(re.text).not.toContain("Filed under");
    expect((await tool(hal.pat, "memory_index", { topic: "readme" })).text).toContain("# Memory: readme");
  });

  it("never shows another user's topics", async () => {
    const ivy = await signupWithToken("ivy");
    await tool(ivy.pat, "save_memory", { title: "Ivy secret", content: "x", topic: "projects/e-mail" });
    const jon = await signupWithToken("jon");
    const { text } = await tool(jon.pat, "memory_index", { topic: "email" });
    expect(text).toContain('No topic matches "email"');
    expect(text).not.toContain("Ivy secret");
    const saved = await tool(jon.pat, "save_memory", { title: "Jon", content: "x", topic: "projects/email" });
    expect(saved.text).not.toContain("Filed under");
  });
});

describe("topic helpers", () => {
  const item = (topic: string | null, updated_at = 0): MemoryListItem =>
    ({ id: 1, slug: "s", title: "t", created_at: 0, updated_at, topic, tags: [], summary: null });

  it("topicKey ignores case, -, _, . and spaces", () => {
    expect(topicKey("Projects/E-Mail")).toBe("projects/email");
    expect(topicKey("my_app/Sub Dir/v1.2")).toBe("myapp/subdir/v12");
  });

  it("matchTopics prefers a match from the root, then any run of segments", () => {
    const topics = ["projects/e-mail", "projects/e-mail/api", "projects/clippr", "work/email", "emailing"];
    expect(matchTopics("projects/email", topics)).toEqual(["projects/e-mail", "projects/e-mail/api"]);
    expect(matchTopics("email", topics)).toEqual(["projects/e-mail", "projects/e-mail/api", "work/email"]);
    expect(matchTopics("e-mail/API", topics)).toEqual(["projects/e-mail/api"]);
    expect(matchTopics("projects", topics)).toEqual(["projects/e-mail", "projects/e-mail/api", "projects/clippr"]);
    expect(matchTopics("mail", topics)).toEqual([]);
    expect(matchTopics("  ", topics)).toEqual([]);
  });

  it("canonicalTopic reuses existing spellings from the root only", () => {
    const existing = ["projects/e-mail", "Learning/Rust"];
    expect(canonicalTopic("projects/email", existing)).toBe("projects/e-mail");
    expect(canonicalTopic("Projects/EMAIL/api", existing)).toBe("projects/e-mail/api");
    expect(canonicalTopic("learning/go", existing)).toBe("Learning/go");
    expect(canonicalTopic("work/email", existing)).toBe("work/email");
    expect(canonicalTopic("brand/new", [])).toBe("brand/new");
  });

  it("renderOverview counts notes per topic, Uncategorized last", () => {
    const md = renderOverview([item("b", 86400), item("a"), item(null), item("b")]);
    expect(md).toContain("4 notes in 3 topics");
    expect(md.indexOf("- a — 1 note")).toBeLessThan(md.indexOf("- b — 2 notes · latest 1970-01-02"));
    expect(md.indexOf("- b —")).toBeLessThan(md.indexOf("- Uncategorized — 1 note"));
  });
});

describe("paste tools", () => {
  it("publishes a public Markdown paste by default", async () => {
    const r = await tool(alice.pat, "publish_paste", { title: "Release notes", content: "# v1" });
    expect(r.text).toContain("(public)");
    const slug = slugFrom(r.text);
    const anon = await call("GET", `/api/documents/${slug}`);
    expect(anon.status).toBe(200);
    expect(anon.data.doc.language).toBe("markdown");
  });

  it("publishes privately, into a collection, or to a group the user is in", async () => {
    const priv = await tool(alice.pat, "publish_paste", { title: "p", content: "x", privacy: "private", language: "typescript" });
    expect((await call("GET", `/api/documents/${slugFrom(priv.text)}`)).status).toBe(403);

    const col = await call("POST", "/api/collections", { name: `snips-${uid()}` }, alice.token);
    const filed = await tool(alice.pat, "publish_paste", { title: "f", content: "x", collection: col.data.collection.name });
    const doc = await call("GET", `/api/documents/${slugFrom(filed.text)}`, undefined, alice.token);
    expect(doc.data.doc.collection_id).toBe(col.data.collection.id);

    const slug = `team-${uid()}`;
    expect((await call("POST", "/api/groups", { name: "Team", slug }, alice.token)).status).toBe(201);
    const grp = await tool(alice.pat, "publish_paste", { title: "g", content: "x", privacy: "group", group: slug });
    expect(grp.isError).toBe(false);
    expect((await tool(bob.pat, "publish_paste", { title: "g", content: "x", privacy: "group", group: slug })).isError).toBe(true);
    expect((await tool(alice.pat, "publish_paste", { title: "g", content: "x", privacy: "group" })).isError).toBe(true);
  });

  it("reads pastes the user can see, not others' private ones", async () => {
    const priv = await call("POST", "/api/documents", { title: "Alice private", content: "hidden", privacy: "private" }, alice.token);
    const mine = await tool(alice.pat, "read_paste", { slug: priv.data.slug });
    expect(mine.text).toContain("Title: Alice private");
    expect(mine.text).toContain("hidden");
    expect(mine.text).toMatch(/updated_at=\d+/);

    const theirs = await tool(bob.pat, "read_paste", { slug: priv.data.slug });
    expect(theirs.isError).toBe(true);
    expect(theirs.text).not.toContain("hidden");
    expect((await tool(bob.pat, "read_paste", { slug: "does-not-exist" })).isError).toBe(true);
  });

  it("read_paste doesn't count a view", async () => {
    const pub = await call("POST", "/api/documents", { title: "v", content: "x" }, alice.token);
    await tool(bob.pat, "read_paste", { slug: pub.data.slug });
    const doc = await call("GET", `/api/documents/${pub.data.slug}`, undefined, alice.token);
    expect(doc.data.doc.view_count).toBe(0); // the GET returns the count from before its own view
  });

  it("updates pastes the user may edit, with conflict detection", async () => {
    const pub = await call("POST", "/api/documents", { title: "Doc", content: "v1", privacy: "private" }, alice.token);
    const slug = pub.data.slug;
    const read = await tool(alice.pat, "read_paste", { slug });
    const version = Number(read.text.match(/updated_at=(\d+)/)![1]);

    const ok = await tool(alice.pat, "update_paste", { slug, content: "v2", expected_updated_at: version });
    expect(ok.isError).toBe(false);
    const stale = await tool(alice.pat, "update_paste", { slug, content: "v3", expected_updated_at: version });
    expect(stale.isError).toBe(true);
    expect(stale.text).toContain("changed since you read it");
    expect((await call("GET", `/api/documents/${slug}`, undefined, alice.token)).data.doc.content).toBe("v2");

    expect((await tool(bob.pat, "update_paste", { slug, content: "nope" })).isError).toBe(true);
    const pubDoc = await call("POST", "/api/documents", { title: "Public", content: "orig" }, alice.token);
    const denied = await tool(bob.pat, "update_paste", { slug: pubDoc.data.slug, content: "nope" });
    expect(denied.text).toContain("can't edit");
    expect((await tool(alice.pat, "update_paste", { slug })).isError).toBe(true);
  });

  it("lists collections and a collection's pastes", async () => {
    const name = `Recipes ${uid()}`;
    const col = await call("POST", "/api/collections", { name }, alice.token);
    await call("POST", "/api/documents", { title: "Pancakes", content: "flour", collection_id: col.data.collection.id }, alice.token);

    const list = await tool(alice.pat, "list_collections");
    expect(list.text).toContain(`${name} (id ${col.data.collection.id}, personal, 1 paste)`);
    expect((await tool(bob.pat, "list_collections")).text).not.toContain(name);

    const items = await tool(alice.pat, "list_collection", { collection: name.toLowerCase() });
    expect(items.text).toContain("Pancakes");
    expect((await tool(bob.pat, "list_collection", { collection: col.data.collection.id })).isError).toBe(true);
    expect((await tool(alice.pat, "list_collection", { collection: "no such thing" })).isError).toBe(true);
  });

  it("search filters by mine and language", async () => {
    const word = `zebra${uid()}`;
    await call("POST", "/api/documents", { title: "a", content: `${word} one`, language: "python" }, alice.token);
    await call("POST", "/api/documents", { title: "b", content: `${word} two` }, bob.token);
    expect((await tool(alice.pat, "search", { query: word })).text).toContain("2 results");
    expect((await tool(alice.pat, "search", { query: word, mine: true })).text).toContain("1 result:");
    expect((await tool(alice.pat, "search", { query: word, language: "python" })).text).toContain("1 result:");
    expect((await tool(alice.pat, "search", { query: "a" })).isError).toBe(true);
  });

  it("lists recent pastes", async () => {
    const r = await tool(alice.pat, "list_recent_pastes", { limit: 3 });
    expect(r.text.split("\n")).toHaveLength(3);
  });
});

describe("checklist tools", () => {
  const list = "- [ ] Write tests\n- [ ] Rate-limit forwarding per account\n- [ ] Rate-limit logins\n- [x] Ship it";
  const newList = async (token: string, extra: Json = {}) =>
    (await call("POST", "/api/documents", { title: "Todo", content: list, language: "checklist", privacy: "private", ...extra }, token)).data.slug as string;
  const content = async (slug: string, token: string) => (await call("GET", `/api/documents/${slug}`, undefined, token)).data.doc;

  it("ticks items by number and by text, and reports progress", async () => {
    const slug = await newList(alice.token);
    const r = await tool(alice.pat, "check_items", { slug, items: [1, "forwarding"] });
    expect(r.isError).toBe(false);
    expect(r.text).toContain("Ticked 2 items");
    expect(r.text).toContain("3 of 4 done");
    expect(r.text).toContain("2. [x] Rate-limit forwarding per account");
    const doc = await content(slug, alice.token);
    expect(doc.content).toBe("- [x] Write tests\n- [x] Rate-limit forwarding per account\n- [ ] Rate-limit logins\n- [x] Ship it");

    const un = await tool(alice.pat, "check_items", { slug, items: ["SHIP IT"], checked: false });
    expect(un.text).toContain("Unticked 1 item");
    expect((await content(slug, alice.token)).content).toContain("- [ ] Ship it");
  });

  it("refuses ambiguous or unknown items without changing anything", async () => {
    const slug = await newList(alice.token);
    const before = (await content(slug, alice.token)).updated_at;
    const amb = await tool(alice.pat, "check_items", { slug, items: [1, "rate-limit"] });
    expect(amb.isError).toBe(true);
    expect(amb.text).toContain("matches several items");
    expect((await tool(alice.pat, "check_items", { slug, items: [9] })).text).toContain("no item 9");
    expect((await tool(alice.pat, "check_items", { slug, items: ["nothing like it"] })).isError).toBe(true);
    expect((await tool(alice.pat, "check_items", { slug, items: [] })).isError).toBe(true);
    const doc = await content(slug, alice.token);
    expect(doc.updated_at).toBe(before);
    expect(doc.content).toBe(list);
  });

  it("ticking an already-ticked item doesn't bump the version", async () => {
    const slug = await newList(alice.token);
    const before = (await content(slug, alice.token)).updated_at;
    expect((await tool(alice.pat, "check_items", { slug, items: ["Ship it"] })).isError).toBe(false);
    expect((await content(slug, alice.token)).updated_at).toBe(before);
  });

  it("adds items to the end and makes them searchable", async () => {
    const slug = await newList(alice.token);
    const word = `walrus${uid()}`;
    const r = await tool(alice.pat, "add_checklist_items", { slug, items: [`Feed the ${word}`, "  Clean   up  "] });
    expect(r.isError).toBe(false);
    expect(r.text).toContain("Added 2 items");
    expect(r.text).toContain("1 of 6 done");
    expect((await content(slug, alice.token)).content.endsWith(`- [ ] Feed the ${word}\n- [ ] Clean up`)).toBe(true);
    expect((await tool(alice.pat, "search", { query: word })).text).toContain("1 result");

    expect((await tool(alice.pat, "add_checklist_items", { slug, items: ["  "] })).isError).toBe(true);
    expect((await tool(alice.pat, "add_checklist_items", { slug, items: ["x".repeat(501)] })).isError).toBe(true);
  });

  it("only works on checklists the user may change", async () => {
    const slug = await newList(alice.token);
    const hidden = await tool(bob.pat, "check_items", { slug, items: [1] });
    expect(hidden.isError).toBe(true);
    expect(hidden.text).toContain("not found");

    const pub = await newList(alice.token, { privacy: "public" });
    expect((await tool(bob.pat, "check_items", { slug: pub, items: [1] })).text).toContain("can't change");
    expect((await tool(bob.pat, "add_checklist_items", { slug: pub, items: ["x"] })).text).toContain("can't change");

    const md = await call("POST", "/api/documents", { title: "Notes", content: "- [ ] looks like a list" }, alice.token);
    expect((await tool(alice.pat, "check_items", { slug: md.data.slug, items: [1] })).text).toContain("isn't a checklist");
  });

  it("group members can tick a group checklist", async () => {
    const gslug = `todo-${uid()}`;
    const g = await call("POST", "/api/groups", { name: "Todo", slug: gslug }, alice.token);
    const inv = await call("POST", `/api/groups/${gslug}/invites`, {}, alice.token);
    expect((await call("POST", `/api/groups/join/${inv.data.code}`, undefined, bob.token)).status).toBe(200);
    const slug = await newList(alice.token, { privacy: "group", group_id: g.data.group.id });
    expect((await tool(bob.pat, "check_items", { slug, items: ["write tests"] })).isError).toBe(false);
    expect((await content(slug, alice.token)).content).toContain("- [x] Write tests");
  });

  it("read_paste shows checklist progress", async () => {
    const slug = await newList(alice.token);
    expect((await tool(alice.pat, "read_paste", { slug })).text).toContain("Checklist: 1 of 4 done");
  });
});

describe("group tools", () => {
  let carol: Awaited<ReturnType<typeof signupWithToken>>;
  let slug: string;
  let groupId: number;

  beforeAll(async () => {
    carol = await signupWithToken("carol");
    slug = `sit-${uid()}`;
    const g = await call("POST", "/api/groups", { name: "SIT Team", slug, description: "Mail work" }, alice.token);
    groupId = g.data.group.id;
    const inv = await call("POST", `/api/groups/${slug}/invites`, {}, alice.token);
    expect((await call("POST", `/api/groups/join/${inv.data.code}`, undefined, bob.token)).status).toBe(200);
  });

  it("lists the user's groups with role and counts", async () => {
    await call("POST", "/api/documents", { title: "Count me", content: "x", privacy: "group", group_id: groupId }, alice.token);
    const a = await tool(alice.pat, "list_groups");
    expect(a.text).toContain(`SIT Team — slug ${slug}`);
    expect(a.text).toMatch(new RegExp(`slug ${slug} · \\w+ · you: owner · 2 members · \\d+ pastes? · last change`));
    expect(a.text).toContain("Mail work");
    expect((await tool(bob.pat, "list_groups")).text).toContain("you: member");
    expect((await tool(carol.pat, "list_groups")).text).toBe("You're not in any groups.");
  });

  it("lists pastes members shared with the group, newest first, and nothing else", async () => {
    const word = uid();
    await call("POST", "/api/documents", { title: `Alice ${word}`, content: "a", privacy: "group", group_id: groupId }, alice.token);
    await call("POST", "/api/documents", { title: `Bob ${word}`, content: "b", privacy: "group", group_id: groupId }, bob.token);
    await call("POST", "/api/documents", { title: `Public ${word}`, content: "p" }, bob.token);

    const r = await tool(alice.pat, "list_group_pastes", { group: slug });
    expect(r.isError).toBe(false);
    expect(r.text).toContain(`Bob ${word}`);
    expect(r.text).toContain("by @");
    expect(r.text).not.toContain(`Public ${word}`);
    expect(r.text.indexOf(`Bob ${word}`)).toBeLessThan(r.text.indexOf(`Alice ${word}`));

    // by name (any case) or id too
    expect((await tool(bob.pat, "list_group_pastes", { group: "sit team" })).text).toContain(`Alice ${word}`);
    expect((await tool(bob.pat, "list_group_pastes", { group: groupId })).text).toContain(`Alice ${word}`);
    expect((await tool(alice.pat, "list_group_pastes", { group: slug, limit: 1 })).text).toContain("…and more");
  });

  it("days limits to recent changes", async () => {
    const old = await call("POST", "/api/documents", { title: "Ancient", content: "x", privacy: "group", group_id: groupId }, alice.token);
    const { db } = await import("../db/client.js");
    await db.prepare("UPDATE documents SET updated_at = unixepoch() - 30 * 86400 WHERE slug = ?").run(old.data.slug);
    expect((await tool(alice.pat, "list_group_pastes", { group: slug })).text).toContain("Ancient");
    const recent = await tool(alice.pat, "list_group_pastes", { group: slug, days: 7 });
    expect(recent.text).toContain("changed in the last 7 days");
    expect(recent.text).not.toContain("Ancient");
    expect((await tool(alice.pat, "list_group_pastes", { group: slug, days: 0 })).isError).toBe(true);
  });

  it("non-members can't list a group's pastes", async () => {
    const r = await tool(carol.pat, "list_group_pastes", { group: slug });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("not in a group");
    expect((await tool(alice.pat, "list_group_pastes", {})).isError).toBe(true);
  });

  it("publish_paste accepts a group name", async () => {
    const r = await tool(bob.pat, "publish_paste", { title: "By name", content: "x", privacy: "group", group: "SIT team" });
    expect(r.isError).toBe(false);
    expect((await tool(carol.pat, "publish_paste", { title: "n", content: "x", privacy: "group", group: slug })).isError).toBe(true);
  });
});

describe("draw_diagram", () => {
  const nodes = [{ id: "web", label: "Web app", color: "blue" }, { id: "api", label: "API" }, { id: "db", label: "Postgres", shape: "ellipse" }];
  const edges = [{ from: "web", to: "api", label: "HTTPS" }, { from: "api", to: "db" }];

  it("creates a private diagram paste that's searchable by its labels", async () => {
    const word = `Zanzibar${uid()}`;
    const r = await tool(alice.pat, "draw_diagram", { title: "Arch", nodes: [...nodes, { id: "x", label: word }], edges });
    expect(r.isError).toBe(false);
    expect(r.text).toContain("4 nodes, 2 edges, private");
    const slug = slugFrom(r.text);
    const doc = (await call("GET", `/api/documents/${slug}`, undefined, alice.token)).data.doc;
    expect(doc.language).toBe("diagram");
    expect(JSON.parse(doc.content).type).toBe("excalidraw");
    expect((await call("GET", `/api/documents/${slug}`, undefined, bob.token)).status).toBe(403);
    expect((await tool(alice.pat, "search", { query: word })).text).toContain("1 result");
  });

  it("read_paste summarises a diagram's text unless raw is asked for", async () => {
    const slug = slugFrom((await tool(alice.pat, "draw_diagram", { title: "Arch", nodes, edges })).text);
    const summary = await tool(alice.pat, "read_paste", { slug });
    expect(summary.text).toContain("Excalidraw diagram with");
    expect(summary.text).toContain("Postgres");
    expect(summary.text).not.toContain('"type":"excalidraw"');
    expect((await tool(alice.pat, "read_paste", { slug, raw: true })).text).toContain('"type":"excalidraw"');
  });

  it("redraws an existing diagram, with conflict detection", async () => {
    const first = await tool(alice.pat, "draw_diagram", { title: "Arch", nodes, edges });
    const slug = slugFrom(first.text);
    const version = Number(first.text.match(/updated_at=(\d+)/)![1]);
    const redraw = await tool(alice.pat, "draw_diagram", {
      slug, title: "Arch v2", nodes: [...nodes, { id: "cache", label: "Redis" }], edges: [...edges, { from: "api", to: "cache" }], expected_updated_at: version,
    });
    expect(redraw.text).toContain('Redrew "Arch v2"');
    const doc = (await call("GET", `/api/documents/${slug}`, undefined, alice.token)).data.doc;
    expect(doc.content).toContain("Redis");
    const stale = await tool(alice.pat, "draw_diagram", { slug, title: "Arch v3", nodes, expected_updated_at: version });
    expect(stale.isError).toBe(true);
    expect(stale.text).toContain("changed since you last saw it");

    expect((await tool(bob.pat, "draw_diagram", { slug, title: "x", nodes })).isError).toBe(true);
    const code = await call("POST", "/api/documents", { title: "code", content: "x" }, alice.token);
    expect((await tool(alice.pat, "draw_diagram", { slug: code.data.slug, title: "x", nodes })).text).toContain("isn't a diagram");
  });

  it("rejects bad specs and can share with a group", async () => {
    const bad = await tool(alice.pat, "draw_diagram", { title: "x", nodes, edges: [{ from: "web", to: "nope" }] });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain('no node with id "nope"');

    const gslug = `draw-${uid()}`;
    await call("POST", "/api/groups", { name: "Drawers", slug: gslug }, alice.token);
    const g = await tool(alice.pat, "draw_diagram", { title: "Team", nodes, privacy: "group", group: gslug });
    expect(g.text).toContain(", group,");
    expect((await tool(bob.pat, "draw_diagram", { title: "Team", nodes, privacy: "group", group: gslug })).isError).toBe(true);
  });
});

describe("inbox", () => {
  let dan: Awaited<ReturnType<typeof signupWithToken>>;
  beforeAll(async () => {
    dan = await signupWithToken("dan");
  });

  it("starts empty and creates one personal inbox collection", async () => {
    expect((await tool(dan.pat, "read_inbox")).text).toBe("The inbox is empty.");
    await tool(dan.pat, "read_inbox");
    const cols = (await call("GET", "/api/collections", undefined, dan.token)).data.collections;
    expect(cols.filter((c: any) => c.name === "inbox")).toHaveLength(1);
  });

  it("sends private items and reads them back oldest first, with content", async () => {
    const a = await tool(dan.pat, "send_to_inbox", { title: "Deploy steps", content: "1. bun run migrate" });
    expect(a.text).toContain("1 item waiting");
    const b = await tool(dan.pat, "send_to_inbox", { title: "Snippet", content: "const x = 1;", language: "typescript" });
    expect(b.text).toContain("2 items waiting");

    const slug = slugFrom(a.text);
    expect((await call("GET", `/api/documents/${slug}`, undefined, bob.token)).status).toBe(403);
    expect((await call("GET", `/api/documents/${slug}`, undefined, dan.token)).data.doc.privacy).toBe("private");

    const r = await tool(dan.pat, "read_inbox");
    expect(r.text).toContain("2 items in the inbox");
    expect(r.text).toContain("1. bun run migrate");
    expect(r.text).toContain("const x = 1;");
    expect(r.text.indexOf("Deploy steps")).toBeLessThan(r.text.indexOf("Snippet"));
    expect((await tool(dan.pat, "read_inbox", { limit: 1 })).text).toContain("…and 1 more");
    // nobody else sees it
    expect((await tool(bob.pat, "read_inbox")).text).not.toContain("Deploy steps");
  });

  it("inbox_done takes items out but keeps the paste and its version", async () => {
    const r = await tool(dan.pat, "read_inbox");
    const slugs = [...r.text.matchAll(/slug ([A-Za-z0-9_-]+) ·/g)].map((m) => m[1]);
    expect(slugs).toHaveLength(2);
    const before = (await call("GET", `/api/documents/${slugs[0]}`, undefined, dan.token)).data.doc;

    const done = await tool(dan.pat, "inbox_done", { slugs: [slugs[0], `http://test.local/docs/${slugs[0]}`, "nope123"] });
    expect(done.text).toContain("Took 1 item out of the inbox; 1 left.");
    expect(done.text).toContain("Not in the inbox: nope123");

    const after = (await call("GET", `/api/documents/${slugs[0]}`, undefined, dan.token)).data.doc;
    expect(after.collection_id).toBeNull();
    expect(after.updated_at).toBe(before.updated_at);
    expect((await tool(dan.pat, "read_inbox")).text).not.toContain("Deploy steps");

    // someone else can't clear your inbox items
    expect((await tool(bob.pat, "inbox_done", { slugs: [slugs[1]] })).text).toContain("Not in the inbox");
    expect((await tool(dan.pat, "read_inbox")).text).toContain("Snippet");
    expect((await tool(dan.pat, "inbox_done", { slugs: [] })).isError).toBe(true);
  });

  it("picks up pastes filed into an existing inbox collection from the web app", async () => {
    const erin = await signupWithToken("erin");
    const col = await call("POST", "/api/collections", { name: "Inbox" }, erin.token);
    await call("POST", "/api/documents", { title: "From phone", content: "buy milk", privacy: "private", collection_id: col.data.collection.id }, erin.token);
    const r = await tool(erin.pat, "read_inbox");
    expect(r.text).toContain("From phone");
    const cols = (await call("GET", "/api/collections", undefined, erin.token)).data.collections;
    expect(cols.filter((c: any) => c.name.toLowerCase() === "inbox")).toHaveLength(1);
  });

  it("truncates very long items", async () => {
    const fay = await signupWithToken("fay");
    await tool(fay.pat, "send_to_inbox", { title: "Long", content: "x".repeat(5000) });
    expect((await tool(fay.pat, "read_inbox")).text).toContain("(truncated; read_paste");
  });
});

describe("sharing tools", () => {
  let gus: Awaited<ReturnType<typeof signupWithToken>>;
  let hal: Awaited<ReturnType<typeof signupWithToken>>;
  const handleOf = (u: { user: Json }) => u.user.handle as string;
  beforeAll(async () => {
    gus = await signupWithToken("gus");
    hal = await signupWithToken("hal");
  });

  it("sends a public paste with a message, and the recipient sees it in list_received", async () => {
    const doc = await call("POST", "/api/documents", { title: "Runbook", content: "x" }, gus.token);
    const r = await tool(gus.pat, "share_paste", { slug: doc.data.slug, to: [`@${handleOf(hal)}`], message: "for tomorrow" });
    expect(r.isError).toBe(false);
    expect(r.text).toContain(`@${handleOf(hal)}: sent`);
    expect((await tool(gus.pat, "share_paste", { slug: doc.data.slug, to: [handleOf(hal)] })).text).toContain("already sent before");

    const notes = await call("GET", "/api/sends/inbox", undefined, hal.token);
    expect(notes.data.sends.some((x: Json) => x.slug === doc.data.slug && x.message === "for tomorrow")).toBe(true);

    const got = await tool(hal.pat, "list_received");
    expect(got.text).toContain("Runbook");
    expect(got.text).toContain(`sent by @${handleOf(gus)} (unread)`);
    expect(got.text).toContain("“for tomorrow”");
    expect((await tool(hal.pat, "list_received", { from: handleOf(bob) })).text).toContain("Nothing sent or shared");
    expect((await tool(gus.pat, "list_received")).text).not.toContain("Runbook");
  });

  it("shares a private paste (owner only), granting access", async () => {
    const priv = await call("POST", "/api/documents", { title: "Secret plan", content: "x", privacy: "private" }, gus.token);
    const slug = priv.data.slug;
    expect((await call("GET", `/api/documents/${slug}`, undefined, hal.token)).status).toBe(403);
    const r = await tool(gus.pat, "share_paste", { slug, to: [handleOf(hal)], message: "hi" });
    expect(r.text).toContain("can now view it");
    expect(r.text).toContain("message wasn't delivered");
    expect((await call("GET", `/api/documents/${slug}`, undefined, hal.token)).status).toBe(200);
    expect((await tool(hal.pat, "list_received")).text).toContain(`Secret plan — slug ${slug} · plaintext · shared by @${handleOf(gus)}`);

    // hal can see it now but isn't the owner
    const reshare = await tool(hal.pat, "share_paste", { slug, to: [handleOf(bob)] });
    expect(reshare.isError).toBe(true);
    expect(reshare.text).toContain("Only the owner");
    expect((await tool(bob.pat, "share_paste", { slug, to: [handleOf(hal)] })).text).toContain("not found");
  });

  it("reports per-person problems without failing the rest", async () => {
    const doc = await call("POST", "/api/documents", { title: "Mixed", content: "x" }, gus.token);
    const r = await tool(gus.pat, "share_paste", { slug: doc.data.slug, to: ["no-such-user-xyz", handleOf(gus), handleOf(hal)] });
    expect(r.isError).toBe(false);
    expect(r.text).toContain("no-such-user-xyz: not sent (no clippr user");
    expect(r.text).toContain("not sent (that's you)");
    expect(r.text).toContain(`@${handleOf(hal)}: sent`);
    expect((await tool(gus.pat, "share_paste", { slug: doc.data.slug, to: [] })).isError).toBe(true);
  });

  it("group pastes only go to group members", async () => {
    const gslug = `share-${uid()}`;
    const g = await call("POST", "/api/groups", { name: "Sharers", slug: gslug }, gus.token);
    const doc = await call("POST", "/api/documents", { title: "Team note", content: "x", privacy: "group", group_id: g.data.group.id }, gus.token);
    const r = await tool(gus.pat, "share_paste", { slug: doc.data.slug, to: [handleOf(hal)] });
    expect(r.text).toContain("not a member of this paste's group");
  });

  it("list_received hides pastes the user can no longer open", async () => {
    const doc = await call("POST", "/api/documents", { title: "Soon private", content: "x" }, gus.token);
    await tool(gus.pat, "share_paste", { slug: doc.data.slug, to: [handleOf(hal)] });
    expect((await tool(hal.pat, "list_received")).text).toContain("Soon private");
    await call("PATCH", `/api/documents/${doc.data.slug}`, { privacy: "private" }, gus.token);
    expect((await tool(hal.pat, "list_received")).text).not.toContain("Soon private");
    expect((await tool(hal.pat, "list_received", { days: 0 })).isError).toBe(true);
  });
});

describe("REST search filters", () => {
  it("collection_id needs a collection the caller can see", async () => {
    const col = await call("POST", "/api/collections", { name: "c" }, alice.token);
    const word = `kiwi${uid()}`;
    await call("POST", "/api/documents", { title: "in", content: word, collection_id: col.data.collection.id }, alice.token);
    await call("POST", "/api/documents", { title: "out", content: word }, alice.token);
    const r = await call("GET", `/api/search?q=${word}&collection_id=${col.data.collection.id}`, undefined, alice.token);
    expect(r.data.total).toBe(1);
    expect(r.data.results[0].title).toBe("in");
    expect((await call("GET", `/api/search?q=${word}&collection_id=${col.data.collection.id}`, undefined, bob.token)).status).toBe(404);
    expect((await call("GET", `/api/search?q=${word}&mine=1`, undefined, bob.token)).data.total).toBe(0);
  });
});

describe("sheet tools", () => {
  const getDoc = async (slug: string, token: string) => (await call("GET", `/api/documents/${slug}`, undefined, token)).data.doc;
  const rows = (doc: Json) => JSON.parse(doc.content).rows as string[][];

  it("write_sheet creates a private sheet and shows computed values", async () => {
    const word = `tapir${uid()}`;
    const r = await tool(alice.pat, "write_sheet", { title: "Budget", rows: [["Item", "Cost"], [`${word} rent`, 1200], ["Food", 300], ["Total", "=SUM(B2:B3)"]] });
    expect(r.isError).toBe(false);
    expect(r.text).toContain("| 4 | Total | 1500 |");
    expect(r.text).toContain("B4: =SUM(B2:B3)");
    const slug = slugFrom(r.text);
    const doc = await getDoc(slug, alice.token);
    expect(doc.language).toBe("sheet");
    expect(doc.privacy).toBe("private");
    expect(JSON.parse(doc.content).header).toBe(true);
    expect((await tool(alice.pat, "search", { query: word })).text).toContain(slug);
  });

  it("read_paste shows a sheet as a table, or raw JSON", async () => {
    const slug = slugFrom((await tool(alice.pat, "write_sheet", { title: "T", rows: [["a", "=1+1"]], header: false })).text);
    const r = await tool(alice.pat, "read_paste", { slug });
    expect(r.text).toContain("| 1 | a | 2 |");
    expect(r.text).not.toContain("clippr-sheet");
    expect((await tool(alice.pat, "read_paste", { slug, raw: true })).text).toContain('"type":"clippr-sheet"');
  });

  it("set_cells changes cells by name and grows the sheet", async () => {
    const slug = slugFrom((await tool(alice.pat, "write_sheet", { title: "T", rows: [["a", "b"], ["1", "2"]] })).text);
    const r = await tool(alice.pat, "set_cells", { slug, cells: [{ ref: "b2", value: 5 }, { ref: "C3", value: "=A2+B2" }, { ref: "A1", value: null }] });
    expect(r.isError).toBe(false);
    expect(r.text).toContain("Set 3 cells");
    expect(rows(await getDoc(slug, alice.token))).toEqual([["", "b", ""], ["1", "5", ""], ["", "", "=A2+B2"]]);
    expect(r.text).toContain("| 3 |  |  | 6 |");
    expect((await tool(alice.pat, "set_cells", { slug, cells: [{ ref: "nope", value: 1 }] })).isError).toBe(true);
    expect((await tool(alice.pat, "set_cells", { slug, cells: [{ ref: "BA1", value: 1 }] })).isError).toBe(true);
  });

  it("append_rows adds after the last row", async () => {
    const slug = slugFrom((await tool(alice.pat, "write_sheet", { title: "Log", rows: [["When", "What"], ["Mon", "deploy"]] })).text);
    const r = await tool(alice.pat, "append_rows", { slug, rows: [["Tue", "rollback"], ["Wed"]] });
    expect(r.isError).toBe(false);
    expect(rows(await getDoc(slug, alice.token))).toEqual([["When", "What"], ["Mon", "deploy"], ["Tue", "rollback"], ["Wed", ""]]);
  });

  it("write_sheet with a slug replaces the cells, with conflict detection", async () => {
    const slug = slugFrom((await tool(alice.pat, "write_sheet", { title: "T", rows: [["a"]] })).text);
    const doc = await getDoc(slug, alice.token);
    expect((await tool(alice.pat, "write_sheet", { slug, title: "T2", rows: [["b"]], expected_updated_at: doc.updated_at - 1 })).isError).toBe(true);
    const ok = await tool(alice.pat, "write_sheet", { slug, title: "T2", rows: [["b"]], expected_updated_at: doc.updated_at });
    expect(ok.isError).toBe(false);
    expect(rows(await getDoc(slug, alice.token))).toEqual([["b"]]);
  });

  describe("tabs", () => {
    const tabsOf = (doc: Json) => JSON.parse(doc.content).sheets as { name: string; rows: string[][] }[];
    const make = async () =>
      slugFrom((await tool(alice.pat, "write_sheet", {
        title: "Plan",
        sheets: [{ name: "Budget", rows: [["Item", "Cost"], ["Rent", 100]] }, { name: "Q2 plan", rows: [["a"]], header: false }],
      })).text);

    it("write_sheet creates several tabs; read_paste shows each", async () => {
      const slug = await make();
      const doc = await getDoc(slug, alice.token);
      expect(tabsOf(doc).map((t) => t.name)).toEqual(["Budget", "Q2 plan"]);
      const r = await tool(alice.pat, "read_paste", { slug });
      expect(r.text).toContain("### Tab 1: Budget");
      expect(r.text).toContain("### Tab 2: Q2 plan");
      expect(r.text).toContain("with 2 tabs");
    });

    it("write_sheet refuses bad tabs, and both or neither of rows and sheets", async () => {
      expect((await tool(alice.pat, "write_sheet", { title: "x" })).isError).toBe(true);
      expect((await tool(alice.pat, "write_sheet", { title: "x", rows: [["a"]], sheets: [{ name: "A", rows: [["a"]] }] })).isError).toBe(true);
      const dup = await tool(alice.pat, "write_sheet", { title: "x", sheets: [{ name: "A", rows: [] }, { name: "a", rows: [] }] });
      expect(dup.isError).toBe(true);
      expect(dup.text).toContain("Two tabs");
    });

    it("set_cells names tabs in refs or with sheet; unknown tabs list the real ones", async () => {
      const slug = await make();
      const r = await tool(alice.pat, "set_cells", { slug, cells: [{ ref: "Budget!B2", value: 200 }, { ref: "'Q2 plan'!B1", value: "b" }] });
      expect(r.isError).toBe(false);
      let tabs = tabsOf(await getDoc(slug, alice.token));
      expect(tabs[0].rows[1]).toEqual(["Rent", "200"]);
      expect(tabs[1].rows).toEqual([["a", "b"]]);
      await tool(alice.pat, "set_cells", { slug, sheet: 2, cells: [{ ref: "A2", value: "c" }] });
      tabs = tabsOf(await getDoc(slug, alice.token));
      expect(tabs[1].rows[1][0]).toBe("c");
      const bad = await tool(alice.pat, "set_cells", { slug, cells: [{ ref: "Nope!A1", value: 1 }] });
      expect(bad.isError).toBe(true);
      expect(bad.text).toContain("1. Budget");
    });

    it("append_rows adds to the chosen tab", async () => {
      const slug = await make();
      await tool(alice.pat, "append_rows", { slug, sheet: "q2 PLAN", rows: [["next"]] });
      expect(tabsOf(await getDoc(slug, alice.token))[1].rows).toEqual([["a"], ["next"]]);
    });
  });

  it("refuses other kinds of paste and other people's sheets", async () => {
    const code = slugFrom((await tool(alice.pat, "publish_paste", { title: "c", content: "x", privacy: "private" })).text);
    expect((await tool(alice.pat, "set_cells", { slug: code, cells: [{ ref: "A1", value: 1 }] })).text).toContain("isn't a sheet");
    expect((await tool(alice.pat, "write_sheet", { slug: code, title: "c", rows: [["a"]] })).text).toContain("isn't a sheet");
    const pub = slugFrom((await tool(alice.pat, "write_sheet", { title: "P", rows: [["a"]], privacy: "public" })).text);
    expect((await tool(bob.pat, "set_cells", { slug: pub, cells: [{ ref: "A1", value: 1 }] })).text).toContain("can't change this sheet");
  });
});

describe("Daily Planner tools", () => {
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const today = day(0);
  const yesterday = day(-1);

  it("adds, reads and ticks today's tasks, by number or text", async () => {
    const u = await signupWithToken("plan");
    expect((await tool(u.pat, "planner_today", { date: today })).text).toContain("nothing planned yet");
    const added = await tool(u.pat, "planner_add", { items: ["Write the report", "Call the bank"], date: today });
    expect(added.text).toContain("1. [ ] Write the report\n2. [ ] Call the bank");

    const ticked = await tool(u.pat, "planner_check", { items: [2, "report"], date: today });
    expect(ticked.text).toContain("(2 of 2 done)");
    expect((await tool(u.pat, "planner_check", { items: ["bank"], checked: false, date: today })).text).toContain("2. [ ] Call the bank");

    const rest = await call("GET", `/api/planner?date=${today}`, undefined, u.token);
    expect(rest.data.tasks.map((t: Json) => [t.text, t.done])).toEqual([["Write the report", true], ["Call the bank", false]]);
  });

  it("shows carried-over tasks and how earlier days ended, dropped ones with their note", async () => {
    const u = await signupWithToken("plan");
    await tool(u.pat, "planner_add", { items: ["Old task", "Done task", "Let go"], date: yesterday });
    await tool(u.pat, "planner_check", { items: ["Done task"], date: yesterday });
    const letGo = (await call("GET", `/api/planner?date=${today}`, undefined, u.token)).data.tasks.find((t: Json) => t.text === "Let go");
    expect((await call("POST", `/api/planner/tasks/${letGo.id}/drop`, { date: today, note: "Not needed" }, u.token)).status).toBe(200);

    expect((await tool(u.pat, "planner_today", { date: today })).text).toContain(`1. [ ] Old task (from ${yesterday})`);
    expect((await tool(u.pat, "planner_past", { date: today })).text).toContain(`- ${yesterday}: 1 of 3 done`);
    const past = await tool(u.pat, "planner_past", { date: today, day: yesterday });
    expect(past.text).toContain("1. [ ] Old task (carried over)");
    expect(past.text).toContain("2. [x] Done task (done)");
    expect(past.text).toContain(`3. [ ] Let go (dropped ${today}: Not needed)`);
  });

  it("lists earlier days a page at a time", async () => {
    const u = await signupWithToken("plan");
    for (const d of [day(-4), day(-3), day(-2)]) {
      await db.query("INSERT INTO planner_tasks (user_id, text, position, first_day, done_day) VALUES (?, ?, 0, ?, ?)").run(u.user.id, `On ${d}`, d, d);
    }
    const page = await tool(u.pat, "planner_past", { date: today, limit: 2.5 });
    expect(page.isError).toBe(false);
    expect(page.text).toContain(`- ${day(-2)}: 1 of 1 done\n- ${day(-3)}: 1 of 1 done\n…and 1 earlier day`);
  });

  it("adds nothing when the tasks don't all fit on today's list", async () => {
    const u = await signupWithToken("plan");
    for (let i = 0; i < 499; i++) {
      await db.query("INSERT INTO planner_tasks (user_id, text, position, first_day) VALUES (?, ?, ?, ?)").run(u.user.id, `t${i}`, i, today);
    }
    const r = await tool(u.pat, "planner_add", { items: ["a", "b"], date: today });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("room for 1 more. Nothing was added.");
    expect((await call("GET", `/api/planner?date=${today}`, undefined, u.token)).data.tasks).toHaveLength(499);
  });

  it("refuses missing or bad dates, days, items and unknown tasks", async () => {
    const u = await signupWithToken("plan");
    expect((await tool(u.pat, "planner_today")).text).toContain("date is required");
    expect((await tool(u.pat, "planner_today", { date: day(-5) })).text).toContain("local today");
    expect((await tool(u.pat, "planner_today", { date: "soon" })).text).toContain("YYYY-MM-DD");
    expect((await tool(u.pat, "planner_past", { day: today, date: today })).text).toContain("before today");
    expect((await tool(u.pat, "planner_add", { items: [], date: today })).isError).toBe(true);
    expect((await tool(u.pat, "planner_add", { items: ["x".repeat(501)], date: today })).isError).toBe(true);
    expect((await tool(u.pat, "planner_add", { items: Array(51).fill("x"), date: today })).text).toContain("At most 50 items");
    expect((await tool(u.pat, "planner_check", { items: [1], date: today })).text).toContain("There is no item 1");
    expect((await tool(u.pat, "planner_check", { items: [1], checked: "yes", date: today })).text).toContain("checked must be true or false");
    expect((await tool(u.pat, "planner_past", { date: today })).text).toBe("No earlier days yet.");
  });

  it("keeps each user's planner to themselves", async () => {
    const a = await signupWithToken("plan");
    const b = await signupWithToken("plan");
    await tool(a.pat, "planner_add", { items: ["Private plan"], date: today });
    expect((await tool(b.pat, "planner_today", { date: today })).text).not.toContain("Private plan");
    expect((await tool(b.pat, "planner_check", { items: ["Private plan"], date: today })).isError).toBe(true);
  });
});
