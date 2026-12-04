/**
 * GET /api/documents (the user's own pastes): sorting, filtering, paging, access.
 */
import { describe, it, expect } from "bun:test";
import { db } from "../db/client.js";
import { call, signup } from "../test/helpers.js";

type User = Awaited<ReturnType<typeof signup>>;
const make = async (u: User, title: string, language = "plaintext") => {
  const r = await call("POST", "/api/documents", { title, content: "x", language, privacy: "private" }, u.token);
  expect(r.status).toBe(201);
  return r.data.slug as string;
};
const list = async (u: User, qs = "") => {
  const r = await call("GET", `/api/documents${qs}`, undefined, u.token);
  expect(r.status).toBe(200);
  return r.data;
};

describe("GET /api/documents", () => {
  it("sorts by creation by default and by last change with sort=updated", async () => {
    const u = await signup("dl");
    const a = await make(u, "Alpha");
    const b = await make(u, "Beta");
    const back = (slug: string, s: number) =>
      db.prepare("UPDATE documents SET created_at = created_at - ?, updated_at = updated_at - ? WHERE slug = ?").run(s, s, slug);
    await back(a, 100);
    await back(b, 50);
    expect((await list(u)).docs.map((d: any) => d.slug)).toEqual([b, a]);

    await call("PATCH", `/api/documents/${a}`, { content: "changed" }, u.token);
    expect((await list(u, "?sort=updated")).docs.map((d: any) => d.slug)).toEqual([a, b]);
    expect((await list(u)).docs.map((d: any) => d.slug)).toEqual([b, a]);
  });

  it("filters by title or language, case-insensitively, with total counts", async () => {
    const u = await signup("dq");
    await make(u, "Deploy script", "bash");
    await make(u, "Nginx config", "nginx");
    await make(u, "100% done");
    const byTitle = await list(u, "?q=deploy");
    expect(byTitle.docs.map((d: any) => d.title)).toEqual(["Deploy script"]);
    expect(byTitle.total).toBe(1);
    expect((await list(u, "?q=NGINX")).total).toBe(1);
    // LIKE wildcards in the query are matched literally.
    expect((await list(u, "?q=%25")).docs.map((d: any) => d.title)).toEqual(["100% done"]);
    expect((await list(u, "?q=_")).total).toBe(0);
    expect((await list(u, "?q=")).total).toBe(3);
  });

  it("pages, and only ever lists the caller's own pastes", async () => {
    const u = await signup("dp");
    const other = await signup("do");
    for (const t of ["one", "two", "three"]) await make(u, t);
    await make(other, "not mine");
    const p1 = await list(u, "?limit=2&page=1");
    expect(p1.docs).toHaveLength(2);
    expect(p1.has_more).toBe(true);
    const p2 = await list(u, "?limit=2&page=2");
    expect(p2.docs).toHaveLength(1);
    expect(p2.has_more).toBe(false);
    expect(p1.total).toBe(3);
    expect((await list(u, "?q=not mine")).total).toBe(0);
    expect((await call("GET", "/api/documents")).status).toBe(401);
  });
});
