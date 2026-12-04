/**
 * Every list endpoint pages the same way: ?page=&limit= in; the list plus page, limit, total and
 * has_more out (lib/pagination.ts). One test per endpoint, through the real app.
 */
import { describe, it, expect } from "bun:test";
import { db } from "../db/client.js";
import { call, signup, uid, type Json } from "../test/helpers.js";

type User = Awaited<ReturnType<typeof signup>>;

const get = async (path: string, u?: User) => {
  const r = await call("GET", path, undefined, u?.token);
  expect(r.status).toBe(200);
  return r.data;
};
const paste = async (u: User, body: Json = {}) => {
  const r = await call("POST", "/api/documents", { title: `T ${uid()}`, content: "x", privacy: "public", ...body }, u.token);
  expect(r.status).toBe(201);
  return r.data.slug as string;
};
const group = async (owner: User, ...members: User[]) => {
  const slug = `pg-${uid()}`;
  const g = await call("POST", "/api/groups", { slug, name: `Group ${slug}` }, owner.token);
  expect(g.status).toBe(201);
  const inv = await call("POST", `/api/groups/${slug}/invites`, {}, owner.token);
  expect(inv.status).toBe(201);
  for (const m of members) expect((await call("POST", `/api/groups/join/${inv.data.code}`, undefined, m.token)).status).toBe(200);
  return { slug, id: g.data.group.id as number };
};

/** Walk every page of a list with `limit`, checking the meta on each; returns the items in order. */
async function walk(path: string, key: string, limit: number, u?: User): Promise<Json[]> {
  const sep = path.includes("?") ? "&" : "?";
  const out: Json[] = [];
  let total: number | undefined;
  for (let page = 1; page < 50; page++) {
    const d = await get(`${path}${sep}page=${page}&limit=${limit}`, u);
    expect(d.page).toBe(page);
    expect(d.limit).toBe(limit);
    total ??= d.total;
    expect(d.total).toBe(total!);
    expect(d[key].length).toBeLessThanOrEqual(limit);
    out.push(...d[key]);
    expect(d.has_more).toBe(out.length < total!);
    if (!d.has_more) break;
  }
  expect(out.length).toBe(total!);
  return out;
}

describe("pagination: lists", () => {
  it("collections and the pastes in a collection", async () => {
    const me = await signup("pg-col");
    const ids: number[] = [];
    for (const n of ["b", "a", "c"]) ids.push((await call("POST", "/api/collections", { name: n }, me.token)).data.collection.id);
    const cols = await walk("/api/collections", "collections", 2, me);
    expect(cols.map((c) => c.name)).toEqual(["a", "b", "c"]);

    for (let i = 0; i < 5; i++) await paste(me, { collection_id: ids[0] });
    const docs = await walk(`/api/collections/${ids[0]}`, "documents", 2, me);
    expect(new Set(docs.map((d) => d.slug)).size).toBe(5);
    expect((await get(`/api/collections/${ids[0]}?limit=2`, me)).collection.name).toBe("b");
  });

  it("my groups, group search, group pastes, members, invites and join requests", async () => {
    const owner = await signup("pg-gown");
    const a = await signup("pg-ga");
    const b = await signup("pg-gb");
    const g = await group(owner, a, b);
    await group(owner);
    await group(owner);

    expect((await walk("/api/groups", "groups", 2, owner)).length).toBe(3);
    expect((await walk(`/api/groups/search?q=${g.slug}`, "groups", 1)).map((x) => x.slug)).toEqual([g.slug]);

    for (let i = 0; i < 3; i++) await paste(a, { privacy: "group", group_id: g.id });
    expect((await walk(`/api/groups/${g.slug}/documents`, "documents", 2, owner)).length).toBe(3);
    // Outsiders see no pastes, with the same envelope.
    expect(await get(`/api/groups/${g.slug}/documents`)).toMatchObject({ documents: [], total: 0, has_more: false });

    const members = await walk(`/api/groups/${g.slug}/members`, "members", 2, owner);
    expect(members.map((m) => m.role)).toEqual(["owner", "member", "member"]);

    await call("POST", `/api/groups/${g.slug}/invites`, {}, owner.token);
    expect((await walk(`/api/groups/${g.slug}/invites`, "invites", 1, owner)).length).toBe(2);

    const x = await signup("pg-gx");
    const y = await signup("pg-gy");
    for (const u of [x, y]) expect((await call("POST", `/api/groups/${g.slug}/handle-invites`, { handle: u.user.handle }, owner.token)).status).toBe(201);
    expect((await walk(`/api/groups/${g.slug}/handle-invites`, "invites", 1, owner)).length).toBe(2);

    for (const u of [x, y]) expect((await call("POST", `/api/groups/${g.slug}/requests`, { message: "hi" }, u.token)).status).toBe(201);
    expect((await walk(`/api/groups/${g.slug}/requests`, "requests", 1, owner)).map((r) => r.handle)).toEqual([x.user.handle, y.user.handle]);
  });

  it("comments page by thread, with every reply of a thread on its page", async () => {
    const me = await signup("pg-cm");
    const slug = await paste(me);
    const roots: number[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await call("POST", `/api/documents/${slug}/comments`, { body: `root ${i}` }, me.token);
      roots.push(r.data.comment.id);
      await call("POST", `/api/documents/${slug}/comments`, { body: `reply ${i}`, parent_id: r.data.comment.id }, me.token);
    }
    const p1 = await get(`/api/documents/${slug}/comments?limit=2`, me);
    expect(p1).toMatchObject({ total: 3, comment_count: 6, has_more: true, can_comment: true });
    expect(p1.comments.map((c: Json) => c.body)).toEqual(["root 0", "reply 0", "root 1", "reply 1"]);
    const p2 = await get(`/api/documents/${slug}/comments?limit=2&page=2`, me);
    expect(p2.comments.map((c: Json) => c.body)).toEqual(["root 2", "reply 2"]);
    expect(p2.has_more).toBe(false);
  });

  it("revisions and shares", async () => {
    const me = await signup("pg-rev");
    const slug = await paste(me, { privacy: "private" });
    const doc = (await get(`/api/documents/${slug}`, me)).doc;
    let version = doc.updated_at as number;
    for (let i = 0; i < 3; i++) {
      // A restore-style separate revision each time: move the clock past the fold window.
      await db.prepare("UPDATE document_revisions SET created_at = created_at - 3600 WHERE document_id = ?").run(doc.id);
      const r = await call("PATCH", `/api/documents/${slug}`, { content: `v${i}`, expected_updated_at: version }, me.token);
      expect(r.status).toBe(200);
      version = r.data.doc?.updated_at ?? (await get(`/api/documents/${slug}`, me)).doc.updated_at;
    }
    const revs = await walk(`/api/documents/${slug}/revisions`, "revisions", 2, me);
    expect(revs.length).toBeGreaterThanOrEqual(2);
    expect(revs[0].current).toBe(true);

    for (let i = 0; i < 3; i++) {
      const u = await signup("pg-sh");
      expect((await call("POST", `/api/documents/${slug}/shares`, { handle_or_email: u.user.handle }, me.token)).status).toBe(200);
    }
    expect((await walk(`/api/documents/${slug}/shares`, "shares", 2, me)).length).toBe(3);
  });

  it("notifications, unread first", async () => {
    const me = await signup("pg-nt");
    const other = await signup("pg-nt-o");
    const slugs: string[] = [];
    for (let i = 0; i < 4; i++) {
      const s = await paste(other);
      slugs.push(s);
      expect((await call("POST", "/api/sends", { doc_slug: s, handle_or_email: me.user.handle }, other.token)).status).toBe(201);
    }
    await call("GET", `/api/documents/${slugs[3]}`, undefined, me.token); // newest one read
    const all = await walk("/api/sends/notifications", "notifications", 3, me);
    expect(all.length).toBe(4);
    expect(all[all.length - 1].doc_slug).toBe(slugs[3]); // read ones after the unread
  });

  it("trending, profile pastes, tokens and focus", async () => {
    const me = await signup("pg-misc");
    for (let i = 0; i < 3; i++) await paste(me);
    await paste(me, { privacy: "private" });

    const tr = await get("/api/trending?limit=2");
    expect(tr.results.length).toBe(2);
    expect(tr).toMatchObject({ page: 1, limit: 2, window_days: 7 });
    expect(tr.has_more).toBe(true);

    expect((await walk(`/api/users/${me.user.handle}`, "docs", 3, me)).length).toBe(4);
    const outsider = await signup("pg-out");
    expect((await walk(`/api/users/${me.user.handle}`, "docs", 2, outsider)).length).toBe(3); // public only

    for (let i = 0; i < 3; i++) await call("POST", "/api/tokens", { name: `t${i}` }, me.token);
    expect((await walk("/api/tokens", "tokens", 2, me)).length).toBe(3);

    const focus = await walk("/api/focus", "items", 2, me);
    expect(focus.length).toBe(4); // created pastes count as edits
  });

  it("clamps bad page and limit values instead of failing", async () => {
    const me = await signup("pg-bad");
    await paste(me);
    const d = await get("/api/collections?page=-3&limit=abc", me);
    expect(d).toMatchObject({ page: 1, limit: 50 });
    const s = await get("/api/saved?page=x&limit=0", me);
    expect(s).toMatchObject({ page: 1, limit: 1 });
    const n = await get("/api/sends/notifications?limit=9999", me);
    expect(n.limit).toBe(100);
  });
});
