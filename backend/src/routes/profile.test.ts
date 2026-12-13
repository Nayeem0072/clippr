/**
 * Integration tests for profile pages (GET /api/users/:handle) and profile pins
 * (/api/users/me/pins) through the real app.
 */
import { describe, it, expect } from "bun:test";
import { db } from "../db/client.js";
import { call, signup, uid, type Json } from "../test/helpers.js";

type User = Awaited<ReturnType<typeof signup>>;

const paste = async (u: User, body: Json = {}) => {
  const r = await call("POST", "/api/documents", { title: "T", content: "x", privacy: "public", ...body }, u.token);
  expect(r.status).toBe(201);
  return r.data.slug as string;
};
const profile = async (owner: User, viewer?: User, query = "") => {
  const r = await call("GET", `/api/users/${owner.user.handle}${query}`, undefined, viewer?.token);
  expect(r.status).toBe(200);
  return r.data;
};
const slugsOf = (list: Json[]) => list.map((d) => d.slug);
const pin = (u: User, slug: string) => call("PUT", `/api/users/me/pins/${slug}`, undefined, u.token);

async function groupWith(owner: User, member: User) {
  const slug = `prof-${uid()}`;
  expect((await call("POST", "/api/groups", { slug, name: "Prof Group" }, owner.token)).status).toBe(201);
  const inv = await call("POST", `/api/groups/${slug}/invites`, {}, owner.token);
  expect((await call("POST", `/api/groups/join/${inv.data.code}`, undefined, member.token)).status).toBe(200);
  const g = await call("GET", `/api/groups/${slug}`, undefined, owner.token);
  return { slug, id: g.data.group.id as number };
}

describe("profile page: what a viewer sees", () => {
  it("shows public pastes to anyone, group pastes only to members (marked), private to nobody", async () => {
    const maya = await signup("pm");
    const mate = await signup("pt");
    const stranger = await signup("ps");
    const g = await groupWith(maya, mate);
    const pub = await paste(maya, { title: "Public one" });
    const grp = await paste(maya, { title: "Group one", privacy: "group", group_id: g.id });
    await paste(maya, { title: "Secret", privacy: "private" });

    expect(slugsOf((await profile(maya)).docs)).toEqual([pub]);
    expect(slugsOf((await profile(maya, stranger)).docs)).toEqual([pub]);

    const seen = await profile(maya, mate);
    expect(slugsOf(seen.docs).sort()).toEqual([pub, grp].sort());
    const groupDoc = seen.docs.find((d: Json) => d.slug === grp);
    expect(groupDoc).toMatchObject({ privacy: "group", group_name: "Prof Group", group_slug: g.slug });
    expect(seen.docs.find((d: Json) => d.slug === pub).group_name).toBeNull();

    expect(slugsOf((await profile(maya, maya)).docs).sort()).toEqual([pub, grp].sort());
  });

  it("counts by kind over what the viewer can see, ignoring filters and search", async () => {
    const maya = await signup("pk");
    await paste(maya, { title: "a.ts", language: "typescript" });
    await paste(maya, { title: "b.go", language: "go" });
    await paste(maya, { title: "Notes", language: "markdown", content: "# hi" });
    await paste(maya, { title: "Hidden", privacy: "private" });
    const p = await profile(maya, undefined, "?kind=markdown&q=zzz");
    expect(p.kind_counts).toEqual({ code: 2, markdown: 1, diagram: 0, checklist: 0, sheet: 0 });
    expect(p.docs).toEqual([]);
  });

  it("filters by kind and searches title and text, treating % and _ literally", async () => {
    const maya = await signup("pq");
    const compose = await paste(maya, { title: "docker-compose", content: "services: db" });
    const notes = await paste(maya, { title: "Notes", language: "markdown", content: "run docker prune" });
    const pct = await paste(maya, { title: "100% done" });

    expect(slugsOf((await profile(maya, undefined, "?q=docker")).docs).sort()).toEqual([compose, notes].sort());
    expect(slugsOf((await profile(maya, undefined, "?q=docker&kind=markdown")).docs)).toEqual([notes]);
    expect(slugsOf((await profile(maya, undefined, "?q=%25")).docs)).toEqual([pct]);
    expect(slugsOf((await profile(maya, undefined, "?q=nothing-matches")).docs)).toEqual([]);
  });

  it("lists most recently updated first and pages", async () => {
    const maya = await signup("pp");
    const a = await paste(maya, { title: "A" });
    const b = await paste(maya, { title: "B" });
    const c = await paste(maya, { title: "C" });
    await db.prepare("UPDATE documents SET updated_at = updated_at + 100 WHERE slug = ?").run(a);
    const first = await profile(maya, undefined, "?limit=2");
    expect(slugsOf(first.docs)).toEqual([a, c]);
    expect(first).toMatchObject({ page: 1, total: 3, has_more: true });
    const last = await profile(maya, undefined, "?limit=2&page=2");
    expect(slugsOf(last.docs)).toEqual([b]);
    expect(last.has_more).toBe(false);
  });

  it("404s for an unknown handle and 400s for an unknown kind", async () => {
    expect((await call("GET", `/api/users/nobody-${uid()}`)).status).toBe(404);
    const maya = await signup("pe");
    expect((await call("GET", `/api/users/${maya.user.handle}?kind=video`)).status).toBe(400);
  });

  it("hides email from others", async () => {
    const maya = await signup("pv");
    expect((await profile(maya)).user.email).toBeUndefined();
    expect((await profile(maya, maya)).user.email).toBeDefined();
  });
});

describe("profile pins", () => {
  it("pins own pastes in order, shows them to visitors, and unpins", async () => {
    const maya = await signup("pa");
    const a = await paste(maya, { title: "A" });
    const b = await paste(maya, { title: "B" });
    expect((await pin(maya, a)).status).toBe(200);
    const r = await pin(maya, b);
    expect(slugsOf(r.data.pins)).toEqual([a, b]);
    expect((await pin(maya, a)).status).toBe(200);

    expect(slugsOf((await profile(maya)).pins)).toEqual([a, b]);

    const del = await call("DELETE", `/api/users/me/pins/${a}`, undefined, maya.token);
    expect(slugsOf(del.data.pins)).toEqual([b]);
    expect((await call("DELETE", `/api/users/me/pins/${a}`, undefined, maya.token)).status).toBe(200);
  });

  it("needs auth and only takes your own, non-private pastes", async () => {
    const maya = await signup("pb");
    const bob = await signup("pc");
    const mine = await paste(maya);
    const secret = await paste(maya, { privacy: "private" });
    expect((await call("PUT", `/api/users/me/pins/${mine}`)).status).toBe(401);
    expect((await pin(bob, mine)).status).toBe(403);
    expect((await pin(maya, secret)).status).toBe(400);
    expect((await pin(maya, `missing-${uid()}`)).status).toBe(404);
    expect((await call("DELETE", `/api/users/me/pins/missing-${uid()}`, undefined, maya.token)).status).toBe(404);
  });

  it("allows 6 pins; a pin made private is hidden and stops counting", async () => {
    const maya = await signup("pl");
    const slugs: string[] = [];
    for (let i = 0; i < 7; i++) slugs.push(await paste(maya, { title: `P${i}` }));
    for (const s of slugs.slice(0, 6)) expect((await pin(maya, s)).status).toBe(200);
    expect((await pin(maya, slugs[6])).status).toBe(409);

    const doc = await call("GET", `/api/documents/${slugs[0]}`, undefined, maya.token);
    const patch = await call("PATCH", `/api/documents/${slugs[0]}`, { privacy: "private", expected_updated_at: doc.data.document?.updated_at ?? doc.data.updated_at }, maya.token);
    expect(patch.status).toBe(200);
    expect(slugsOf((await profile(maya)).pins)).not.toContain(slugs[0]);
    expect((await pin(maya, slugs[6])).status).toBe(200);

    const priv = await call("GET", `/api/documents/${slugs[0]}`, undefined, maya.token);
    await call("PATCH", `/api/documents/${slugs[0]}`, { privacy: "public", expected_updated_at: priv.data.document?.updated_at ?? priv.data.updated_at }, maya.token);
    expect(slugsOf((await profile(maya)).pins)).toEqual(slugs.slice(0, 6));
  });

  it("hides a group paste pin from non-members", async () => {
    const maya = await signup("pg");
    const mate = await signup("ph");
    const g = await groupWith(maya, mate);
    const grp = await paste(maya, { privacy: "group", group_id: g.id });
    expect((await pin(maya, grp)).status).toBe(200);
    expect((await profile(maya, mate)).pins[0]).toMatchObject({ slug: grp, group_name: "Prof Group" });
    expect((await profile(maya)).pins).toEqual([]);
  });

  it("reorders; unknown or repeated slugs are a 400", async () => {
    const maya = await signup("pr");
    const a = await paste(maya);
    const b = await paste(maya);
    const c = await paste(maya);
    for (const s of [a, b, c]) await pin(maya, s);
    const r = await call("PUT", "/api/users/me/pins", { slugs: [c, a] }, maya.token);
    expect(r.status).toBe(200);
    expect(slugsOf(r.data.pins)).toEqual([c, a, b]);
    expect((await call("PUT", "/api/users/me/pins", { slugs: [a, a] }, maya.token)).status).toBe(400);
    expect((await call("PUT", "/api/users/me/pins", { slugs: [`x-${uid()}`] }, maya.token)).status).toBe(400);
    expect((await call("PUT", "/api/users/me/pins", { slugs: "nope" }, maya.token)).status).toBe(400);
    const other = await signup("ps2");
    expect((await call("PUT", "/api/users/me/pins", { slugs: [a] }, other.token)).status).toBe(400);
  });
});
