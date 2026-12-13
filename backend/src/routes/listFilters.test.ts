/**
 * Kind / privacy / group filters on every paste list (lib/listFilters.ts), through the real app.
 */
import { describe, it, expect, beforeAll } from "bun:test";
import { app } from "../app.js";
import { kindOf, listFilterSql, matchesListFilter, parseListFilter } from "../lib/listFilters.js";

type Json = Record<string, any>;

async function call(method: string, path: string, body?: unknown, token?: string) {
  const res = await app.fetch(
    new Request(`http://test.local${path}`, {
      method,
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  );
  return { status: res.status, data: (await res.json()) as Json };
}

const uid = Math.random().toString(36).slice(2, 8);
const handle = (n: string) => `lf${n}-${uid}`;

async function signup(name: string) {
  const r = await call("POST", "/api/auth/signup", { email: `${handle(name)}@example.com`, password: "password123", handle: handle(name) });
  expect(r.status).toBe(201);
  return { token: r.data.token as string, user: r.data.user as Json };
}

const q = (o: Record<string, string>) => new URLSearchParams(o).toString();

describe("parseListFilter / listFilterSql / matchesListFilter", () => {
  const parse = (o: Record<string, string>) => parseListFilter((k) => o[k]);

  it("parses comma lists and rejects unknown values", () => {
    expect(parse({})).toEqual({ kinds: [], privacies: [], groupIds: [] });
    expect(parse({ kind: "code,sheet", privacy: "group", group: "3,3,4" })).toEqual({
      kinds: ["code", "sheet"], privacies: ["group"], groupIds: [3, 4],
    });
    expect("error" in parse({ kind: "video" })).toBe(true);
    expect("error" in parse({ privacy: "secret" })).toBe(true);
    expect("error" in parse({ group: "abc" })).toBe(true);
    expect("error" in parse({ group: "-1" })).toBe(true);
  });

  it("treats every language that isn't a special kind as code", () => {
    expect(kindOf("python")).toBe("code");
    expect(kindOf("plaintext")).toBe("code");
    expect(kindOf("markdown")).toBe("markdown");
    expect(kindOf("sheet")).toBe("sheet");
  });

  it("builds no SQL without filters", () => {
    expect(listFilterSql({ kinds: [], privacies: [], groupIds: [] })).toEqual({ sql: "", args: [] });
  });

  it("only matches a group filter on group pastes", () => {
    const f = { kinds: [], privacies: [], groupIds: [7] };
    expect(matchesListFilter({ language: "python", privacy: "group", group_id: 7 }, f)).toBe(true);
    expect(matchesListFilter({ language: "python", privacy: "public", group_id: 7 }, f)).toBe(false);
    expect(matchesListFilter({ language: "python", privacy: "group", group_id: 8 }, f)).toBe(false);
  });
});

describe("list endpoints filter by kind, privacy and group", () => {
  let alice: { token: string; user: Json };
  let bob: { token: string; user: Json };
  let groupId: number;
  const groupSlug = `lfg-${uid}`;
  const word = `quokka${uid}`;
  const slugs: Record<string, string> = {};

  beforeAll(async () => {
    alice = await signup("alice");
    bob = await signup("bob");
    expect((await call("POST", "/api/groups", { slug: groupSlug, name: "LF Group" }, alice.token)).status).toBe(201);
    groupId = (await call("GET", `/api/groups/${groupSlug}`, undefined, alice.token)).data.group.id;
    const inv = await call("POST", `/api/groups/${groupSlug}/invites`, {}, alice.token);
    expect((await call("POST", `/api/groups/join/${inv.data.code}`, undefined, bob.token)).status).toBe(200);

    const col = await call("POST", "/api/collections", { name: `lf-${uid}` }, alice.token);
    expect(col.status).toBe(201);
    const collection_id = col.data.collection.id;

    const make = async (key: string, body: Json, token = alice.token) => {
      const r = await call("POST", "/api/documents", { title: `${key} ${word}`, collection_id, ...body }, token);
      expect(r.status).toBe(201);
      slugs[key] = r.data.slug ?? r.data.doc?.slug;
    };
    await make("code", { content: `print("${word}")`, language: "python", privacy: "public" });
    await make("md", { content: `# ${word}`, language: "markdown", privacy: "private" });
    await make("list", { content: `- [ ] ${word}`, language: "checklist", privacy: "group", group_id: groupId });
    // Bob's group paste: not Alice's, so not in her collection.
    await make("bobList", { content: `- [ ] ${word} bob`, language: "checklist", privacy: "group", group_id: groupId, collection_id: undefined }, bob.token);
  });

  const mineOnly = (items: Json[]) => items.map((i) => i.slug).filter((s) => Object.values(slugs).includes(s)).sort();
  const expected = (...keys: string[]) => keys.map((k) => slugs[k]).sort();

  it("Library", async () => {
    const list = async (o: Record<string, string>) =>
      mineOnly((await call("GET", `/api/library?${q(o)}`, undefined, alice.token)).data.items);
    expect(await list({})).toEqual(expected("code", "md", "list"));
    expect(await list({ kind: "code" })).toEqual(expected("code"));
    expect(await list({ kind: "markdown,checklist" })).toEqual(expected("md", "list"));
    expect(await list({ privacy: "private" })).toEqual(expected("md"));
    expect(await list({ group: String(groupId) })).toEqual(expected("list"));
    expect(await list({ kind: "code", privacy: "private" })).toEqual([]);
    // Tab counts ignore the filters.
    const r = await call("GET", `/api/library?kind=sheet`, undefined, alice.token);
    expect(r.data.items).toEqual([]);
    expect(r.data.counts.all).toBeGreaterThanOrEqual(3);
    expect((await call("GET", "/api/library?kind=video", undefined, alice.token)).status).toBe(400);
  });

  it("Activities (focus)", async () => {
    const list = async (o: Record<string, string>) => {
      const r = await call("GET", `/api/focus?limit=50&${q(o)}`, undefined, alice.token);
      expect(r.status).toBe(200);
      return { slugs: mineOnly(r.data.items), total: r.data.total as number };
    };
    expect((await list({})).slugs).toEqual(expected("code", "md", "list"));
    const checklists = await list({ kind: "checklist" });
    expect(checklists.slugs).toEqual(expected("list"));
    expect(checklists.total).toBe(1);
    expect((await list({ privacy: "public,private" })).slugs).toEqual(expected("code", "md"));
    expect((await call("GET", "/api/focus?privacy=nope", undefined, alice.token)).status).toBe(400);
  });

  it("Search", async () => {
    const list = async (o: Record<string, string>, token = alice.token) =>
      mineOnly((await call("GET", `/api/search?${q({ q: word, ...o })}`, undefined, token)).data.results);
    expect(await list({})).toEqual(expected("code", "md", "list", "bobList"));
    expect(await list({ kind: "checklist" })).toEqual(expected("list", "bobList"));
    expect(await list({ group: String(groupId) })).toEqual(expected("list", "bobList"));
    expect(await list({ kind: "code" })).toEqual(expected("code"));
    // Filters never widen access: Bob doesn't see Alice's private paste.
    expect(await list({ privacy: "private" }, bob.token)).toEqual([]);
  });

  it("Collection page", async () => {
    const cols = await call("GET", "/api/collections", undefined, alice.token);
    const id = cols.data.collections.find((c: Json) => c.name === `lf-${uid}`).id;
    const list = async (o: Record<string, string>) =>
      mineOnly((await call("GET", `/api/collections/${id}?${q(o)}`, undefined, alice.token)).data.documents);
    expect(await list({})).toEqual(expected("code", "md", "list"));
    expect(await list({ kind: "markdown" })).toEqual(expected("md"));
    const r = await call("GET", `/api/collections/${id}?privacy=group`, undefined, alice.token);
    expect(r.data.total).toBe(1);
    expect((await call("GET", `/api/collections/${id}?kind=x`, undefined, alice.token)).status).toBe(400);
  });

  it("Group page: kind and author", async () => {
    const list = async (o: Record<string, string>, token = alice.token) =>
      mineOnly((await call("GET", `/api/groups/${groupSlug}/documents?${q(o)}`, undefined, token)).data.documents);
    expect(await list({})).toEqual(expected("list", "bobList"));
    expect(await list({ kind: "code" })).toEqual([]);
    expect(await list({ author: handle("bob") })).toEqual(expected("bobList"));
    expect(await list({ author: `@${handle("alice").toUpperCase()}` })).toEqual(expected("list"));
    // Non-members still see nothing.
    const carol = await signup("carol");
    expect(await list({ kind: "checklist" }, carol.token)).toEqual([]);
  });

  it("Profile", async () => {
    const list = async (o: Record<string, string>, token?: string) =>
      mineOnly((await call("GET", `/api/users/${handle("alice")}?${q(o)}`, undefined, token)).data.docs);
    expect(await list({ kind: "markdown" }, alice.token)).toEqual([]);
    expect(await list({ privacy: "group" }, alice.token)).toEqual(expected("list"));
    expect(await list({ privacy: "group" }, bob.token)).toEqual(expected("list"));
    expect(await list({ privacy: "private" }, bob.token)).toEqual([]);
    expect(await list({ privacy: "group" })).toEqual([]);
    expect(await list({ kind: "code" })).toEqual(expected("code"));
  });
});
