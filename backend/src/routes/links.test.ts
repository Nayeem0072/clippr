/**
 * Integration tests for secret links (/api/links and /api/documents/:slug/link) through the real app.
 */
import { describe, expect, it } from "bun:test";
import { db } from "../db/client.js";
import { MAX_LINK_REQUESTS, MAX_REQUESTS_PER_HOUR, REQUEST_KEEP_DAYS, openLink } from "../lib/secretLinks.js";
import { call, signup, type Json } from "../test/helpers.js";

type User = Awaited<ReturnType<typeof signup>>;
const DAY = 86_400;
const now = () => Math.floor(Date.now() / 1000);

async function linked(owner: User, days = 3) {
  const r = await call("POST", "/api/documents", { title: "Server log", content: "top secret line", privacy: "private", link_days: days }, owner.token);
  expect(r.status).toBe(201);
  const { doc } = (await call("GET", `/api/documents/${r.data.slug}`, undefined, owner.token)).data;
  return { slug: r.data.slug as string, id: doc.id as number, link: doc.link as { key: string; expires_at: number } };
}
const expire = (id: number) => db.prepare("UPDATE document_links SET expires_at = unixepoch() WHERE doc_id = ?").run(id);
const visit = (key: string, token?: string) => call("GET", `/api/links/${key}`, undefined, token);
let visitors = 0;
/** Asks as a new visitor (its own IP) unless `ip` is given. */
const ask = (key: string, body: unknown, token?: string, ip = `10.0.0.${++visitors}`) =>
  call("POST", `/api/links/${key}/requests`, body, token, { "x-forwarded-for": ip });
const requests = (slug: string, u: User, q = "") => call("GET", `/api/documents/${slug}/link/requests${q}`, undefined, u.token);
const bell = async (u: User) => ({
  count: (await call("GET", "/api/sends/unread-count", undefined, u.token)).data.count as number,
  items: ((await call("GET", "/api/sends/notifications", undefined, u.token)).data.notifications as Json[]).filter((n) => n.type === "link_request"),
});

describe("secret links: making one", () => {
  it("opens a new private paste to anyone with the link for the chosen days", async () => {
    const owner = await signup("sla");
    const p = await linked(owner, 3);
    expect(Math.abs(p.link.expires_at - (now() + 3 * DAY))).toBeLessThan(5);

    const r = await visit(p.link.key);
    expect(r.status).toBe(200);
    expect(r.res.headers.get("cache-control")).toBe("no-store");
    expect(r.data).toMatchObject({ open: true, title: "Server log", owner: { handle: owner.user.handle }, doc: { content: "top secret line", language: "plaintext" } });
    expect(Object.keys(r.data.doc).sort()).toEqual(["content", "highlighted_html", "language"]);
  });

  it("rejects bad days and pastes that aren't private, and creates nothing", async () => {
    const u = await signup("slb");
    for (const link_days of [0, -1, 1.5, 366, "3", null]) {
      expect((await call("POST", "/api/documents", { content: "x", privacy: "private", link_days }, u.token)).status).toBe(400);
    }
    expect((await call("POST", "/api/documents", { content: "x", privacy: "public", link_days: 3 }, u.token)).status).toBe(400);
    expect((await call("GET", "/api/documents", undefined, u.token)).data.total).toBe(0);

    const pub = (await call("POST", "/api/documents", { content: "x" }, u.token)).data.slug;
    expect((await call("PUT", `/api/documents/${pub}/link`, { days: 3 }, u.token)).status).toBe(400);
    const priv = (await call("POST", "/api/documents", { content: "x", privacy: "private" }, u.token)).data.slug;
    expect((await call("PUT", `/api/documents/${priv}/link`, {}, u.token)).status).toBe(400);
    expect((await call("PUT", `/api/documents/${priv}/link`, { days: 365 }, u.token)).status).toBe(200);
  });

  it("can't be opened on a paste that has stopped being private", async () => {
    const u = await signup("slw");
    const p = await linked(u);
    await call("PATCH", `/api/documents/${p.slug}`, { privacy: "public" }, u.token);
    expect(await openLink(p.id, 3)).toBeNull();
    await call("PATCH", `/api/documents/${p.slug}`, { privacy: "private" }, u.token);
    expect((await call("GET", `/api/documents/${p.slug}`, undefined, u.token)).data.doc.link).toBeNull();
  });

  it("gives no other access, and tells only the owner about the link", async () => {
    const [owner, other] = [await signup("slc"), await signup("sld")];
    const p = await linked(owner);
    expect((await visit(p.link.key, other.token)).status).toBe(200);
    for (const path of ["", "/latest", "/comments", "/revisions"]) {
      expect((await call("GET", `/api/documents/${p.slug}${path}`, undefined, other.token)).status).toBe(403);
    }
    await call("POST", `/api/documents/${p.slug}/shares`, { handle_or_email: other.user.handle }, owner.token);
    expect((await call("GET", `/api/documents/${p.slug}`, undefined, other.token)).data.doc.link).toBeNull();
  });
});

describe("secret links: managing", () => {
  it("is the owner's alone", async () => {
    const [owner, other] = [await signup("sle"), await signup("slf")];
    const p = await linked(owner);
    const calls: [string, string, unknown?][] = [["PUT", "/link", { days: 2 }], ["DELETE", "/link"], ["GET", "/link/requests"], ["DELETE", "/link/requests/1"]];
    for (const [method, path, body] of calls) {
      expect((await call(method, `/api/documents/${p.slug}${path}`, body, other.token)).status).toBe(403);
      expect((await call(method, `/api/documents/${p.slug}${path}`, body)).status).toBe(401);
      expect((await call(method, `/api/documents/nope1234${path}`, body, owner.token)).status).toBe(404);
    }
    expect((await visit(p.link.key)).data.open).toBe(true);
  });

  it("stops working when turned off, and a new link gets a new key", async () => {
    const owner = await signup("slg");
    const p = await linked(owner);
    expect((await call("DELETE", `/api/documents/${p.slug}/link`, undefined, owner.token)).status).toBe(200);
    expect((await visit(p.link.key)).status).toBe(404);
    expect((await ask(p.link.key, { name: "Sam" })).status).toBe(404);
    const again = await call("PUT", `/api/documents/${p.slug}/link`, { days: 1 }, owner.token);
    expect(again.data.link.key).not.toBe(p.link.key);
  });

  it("goes when the paste stops being private or is deleted, but survives other edits", async () => {
    const owner = await signup("slh");
    const a = await linked(owner);
    await call("PATCH", `/api/documents/${a.slug}`, { title: "Renamed", privacy: "private" }, owner.token);
    expect((await visit(a.link.key)).data.title).toBe("Renamed");
    await call("PATCH", `/api/documents/${a.slug}`, { privacy: "public" }, owner.token);
    expect((await visit(a.link.key)).status).toBe(404);
    await call("PATCH", `/api/documents/${a.slug}`, { privacy: "private" }, owner.token);
    expect((await visit(a.link.key)).status).toBe(404);

    const b = await linked(owner);
    await call("DELETE", `/api/documents/${b.slug}`, undefined, owner.token);
    expect((await visit(b.link.key)).status).toBe(404);
  });
});

describe("secret links: after they expire", () => {
  it("shows the title but never the content", async () => {
    const owner = await signup("sli");
    const p = await linked(owner);
    await expire(p.id);
    const r = await visit(p.link.key);
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ open: false, title: "Server log", owner: { handle: owner.user.handle } });
    expect(JSON.stringify(r.data)).not.toContain("top secret");
    expect(r.data.doc).toBeUndefined();
  });

  it("lets a visitor without an account ask, tells the owner, and opens the same link again", async () => {
    const owner = await signup("slj");
    const p = await linked(owner);
    expect((await ask(p.link.key, { name: "Sam" })).status).toBe(409);
    await expire(p.id);
    expect((await requests(p.slug, owner)).data).toMatchObject({ requests: [], total: 0 });

    expect((await ask(p.link.key, { name: " Sam ", message: "Need it for the audit" })).status).toBe(201);
    let b = await bell(owner);
    expect(b.count).toBe(1);
    expect(b.items[0]).toMatchObject({ requester_name: "Sam", sender_handle: null, doc_slug: p.slug, doc_title: "Server log", message: "Need it for the audit", read_at: null });

    const list = await requests(p.slug, owner, "?limit=50");
    expect(list.data).toMatchObject({ total: 1, has_more: false, requests: [{ name: "Sam", handle: null, message: "Need it for the audit" }] });
    expect((await bell(owner)).count).toBe(0);

    const opened = await call("PUT", `/api/documents/${p.slug}/link`, { days: 2 }, owner.token);
    expect(opened.data.link.key).toBe(p.link.key);
    expect(Math.abs(opened.data.link.expires_at - (now() + 2 * DAY))).toBeLessThan(5);
    expect((await visit(p.link.key)).data.doc.content).toBe("top secret line");
    b = await bell(owner);
    expect(b.items).toEqual([]);
  });

  it("keeps one request per signed-in user, and Mark all read clears the badge", async () => {
    const [owner, other] = [await signup("slk"), await signup("sll")];
    const p = await linked(owner);
    await expire(p.id);
    expect((await ask(p.link.key, { message: "first" }, other.token)).status).toBe(201);
    expect((await ask(p.link.key, { message: "second" }, other.token)).status).toBe(201);
    expect((await bell(owner)).count).toBe(1);
    expect((await bell(other)).items).toEqual([]);
    await call("PATCH", "/api/sends/read-all", undefined, owner.token);
    expect((await bell(owner)).count).toBe(0);
    expect((await requests(p.slug, owner)).data.requests).toMatchObject([{ handle: other.user.handle, message: "second" }]);
  });

  it("rejects a missing name, long text and the owner's own request", async () => {
    const owner = await signup("slm");
    const p = await linked(owner);
    await expire(p.id);
    for (const body of [{}, { name: "  " }, { name: 5 }, { name: "x".repeat(61) }, { name: "Sam", message: "x".repeat(501) }]) {
      expect((await ask(p.link.key, body)).status).toBe(400);
    }
    expect((await ask(p.link.key, {}, owner.token)).status).toBe(400);
    expect((await visit("nope")).status).toBe(404);
  });

  it("pages requests, dismisses one, and stops taking them at the limit", async () => {
    const owner = await signup("sln");
    const [p, q] = [await linked(owner), await linked(owner)];
    await expire(p.id);
    await expire(q.id);
    for (let i = 0; i < MAX_LINK_REQUESTS; i++) expect((await ask(p.link.key, { name: `V${i}` })).status).toBe(201);
    expect((await ask(p.link.key, { name: "Late" })).status).toBe(429);

    const last = await requests(p.slug, owner, "?limit=20&page=3");
    expect(last.data).toMatchObject({ page: 3, total: MAX_LINK_REQUESTS, has_more: false });
    expect(last.data.requests).toHaveLength(10);
    const id = last.data.requests[0].id;
    expect((await call("DELETE", `/api/documents/${p.slug}/link/requests/abc`, undefined, owner.token)).status).toBe(200);
    await call("DELETE", `/api/documents/${q.slug}/link/requests/${id}`, undefined, owner.token);
    expect((await requests(p.slug, owner)).data.total).toBe(MAX_LINK_REQUESTS);
    await call("DELETE", `/api/documents/${p.slug}/link/requests/${id}`, undefined, owner.token);
    expect((await requests(p.slug, owner)).data.total).toBe(MAX_LINK_REQUESTS - 1);
  });

  it("never goes over the limit when requests arrive together, and still lets someone who asked ask again", async () => {
    const [owner, other] = [await signup("slo"), await signup("slp")];
    const p = await linked(owner);
    await expire(p.id);
    expect((await ask(p.link.key, { message: "first" }, other.token)).status).toBe(201);
    const burst = await Promise.all(Array.from({ length: 80 }, (_, i) => ask(p.link.key, { name: `B${i}` })));
    expect(burst.filter((r) => r.status === 201)).toHaveLength(MAX_LINK_REQUESTS - 1);
    expect((await requests(p.slug, owner)).data.total).toBe(MAX_LINK_REQUESTS);

    expect((await ask(p.link.key, { message: "again" }, other.token)).status).toBe(201);
    const list = await requests(p.slug, owner, "?limit=50");
    expect(list.data.total).toBe(MAX_LINK_REQUESTS);
    expect(list.data.requests.find((r: Json) => r.handle === other.user.handle).message).toBe("again");
  });

  it("limits how often one visitor or user can ask", async () => {
    const [owner, other] = [await signup("slq"), await signup("slr")];
    const p = await linked(owner);
    await expire(p.id);
    for (let i = 0; i < MAX_REQUESTS_PER_HOUR; i++) {
      expect((await ask(p.link.key, { name: "Sam" }, undefined, "10.9.9.9")).status).toBe(201);
      expect((await ask(p.link.key, {}, other.token)).status).toBe(201);
    }
    expect((await ask(p.link.key, { name: "Sam" }, undefined, "10.9.9.9")).status).toBe(429);
    expect((await ask(p.link.key, {}, other.token)).status).toBe(429);
    expect((await ask(p.link.key, { name: "Kim" })).status).toBe(201);
  });

  it("refuses a form posted by another site with the visitor's cookie", async () => {
    const [owner, other] = [await signup("sls"), await signup("slt")];
    const p = await linked(owner);
    await expire(p.id);
    for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data"]) {
      const r = await call("POST", `/api/links/${p.link.key}/requests`, "{}", undefined, { "content-type": type, cookie: `token=${other.token}` });
      expect(r.status).toBe(415);
    }
    expect((await requests(p.slug, owner)).data.total).toBe(0);
  });

  it("cleans names that would pass for a handle", async () => {
    const owner = await signup("slu");
    const p = await linked(owner);
    await expire(p.id);
    expect((await ask(p.link.key, { name: " @@boss\u202E " })).status).toBe(201);
    expect((await ask(p.link.key, { name: "@" })).status).toBe(400);
    expect((await requests(p.slug, owner)).data.requests).toMatchObject([{ name: "boss" }]);
  });

  it("drops requests nobody answered for a long time", async () => {
    const owner = await signup("slv");
    const p = await linked(owner);
    await expire(p.id);
    await ask(p.link.key, { name: "Old" });
    await db.prepare("UPDATE link_requests SET created_at = unixepoch() - ? WHERE doc_id = ?").run((REQUEST_KEEP_DAYS + 1) * DAY, p.id);
    await ask(p.link.key, { name: "New" });
    expect((await requests(p.slug, owner)).data.requests).toMatchObject([{ name: "New" }]);
  });
});
