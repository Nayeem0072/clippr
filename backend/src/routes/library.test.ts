/**
 * Integration tests for the Library (/api/library, lib/library.ts) through the real app.
 */
import { describe, it, expect } from "bun:test";
import { db } from "../db/client.js";
import { call, signup, uid, type Json } from "../test/helpers.js";

type User = Awaited<ReturnType<typeof signup>>;

const library = async (u: User, query = "") => {
  const r = await call("GET", `/api/library${query ? `?${query}` : ""}`, undefined, u.token);
  expect(r.status).toBe(200);
  return r.data as { items: Json[]; counts: Json; total: number; has_more: boolean };
};
const slugs = async (u: User, query = "") => (await library(u, query)).items.map((i) => i.slug);
const paste = async (u: User, body: Json = {}) => {
  const r = await call("POST", "/api/documents", { title: `T ${uid()}`, content: "x", privacy: "public", ...body }, u.token);
  expect(r.status).toBe(201);
  return r.data.slug as string;
};
const send = async (from: User, slug: string, to: User, message?: string) =>
  expect((await call("POST", "/api/sends", { doc_slug: slug, handle_or_email: to.user.handle, message }, from.token)).status).toBe(201);
const share = async (owner: User, slug: string, to: User) =>
  expect((await call("POST", `/api/documents/${slug}/shares`, { handle_or_email: to.user.handle }, owner.token)).status).toBe(200);
const save = async (u: User, slug: string) => expect((await call("POST", "/api/saved", { slug }, u.token)).status).toBe(201);
const unread = async (u: User) => (await call("GET", "/api/library/unread", undefined, u.token)).data.count as number;
/** Move every send/share/save of a paste back in time, so ordering doesn't depend on same-second ties. */
const backdate = async (slug: string, seconds: number) => {
  const id = (await db.query<{ id: number }, [string]>("SELECT id FROM documents WHERE slug = ?").get(slug))!.id;
  await db.prepare("UPDATE document_sends SET created_at = created_at - ? WHERE doc_id = ?").run(seconds, id);
  await db.prepare("UPDATE document_shares SET created_at = created_at - ? WHERE doc_id = ?").run(seconds, id);
  await db.prepare("UPDATE saved_pastes SET saved_at = saved_at - ? WHERE doc_id = ?").run(seconds, id);
};

describe("library", () => {
  it("needs auth and is empty for a new user", async () => {
    expect((await call("GET", "/api/library")).status).toBe(401);
    const u = await signup("lib-new");
    const l = await library(u);
    expect(l.items).toEqual([]);
    expect(l.counts).toEqual({ all: 0, unread: 0, shared: 0, saved: 0 });
  });

  it("merges sent, privately shared and saved pastes, newest first, one row per paste", async () => {
    const me = await signup("lib-me");
    const rahim = await signup("lib-rahim");
    const tanvir = await signup("lib-tanvir");

    const sent = await paste(rahim, { title: "Incident timeline" });
    await send(rahim, sent, me, "Can you add the failover part?");
    await backdate(sent, 300);
    const priv = await paste(tanvir, { title: "Terraform module", privacy: "private" });
    await share(tanvir, priv, me);
    await backdate(priv, 200);
    const both = await paste(rahim, { title: "Rate limits" });
    await send(rahim, both, me, "Thoughts?");
    await save(me, both);
    await backdate(both, 100);
    const kept = await paste(tanvir, { title: "Bun test setup" });
    await save(me, kept);

    const all = await library(me);
    expect(all.items.map((i) => i.slug)).toEqual([kept, both]); // All = your pastes + saved ones
    expect(all.counts).toEqual({ all: 2, unread: 3, shared: 3, saved: 2 });
    const l = await library(me, "view=shared");
    expect(l.items.map((i) => i.slug)).toEqual([both, priv, sent]); // all unread, newest first

    const s = l.items.find((i) => i.slug === sent)!;
    expect(s.sent).toMatchObject({ by_handle: rahim.user.handle, message: "Can you add the failover part?" });
    expect(s).toMatchObject({ unread: true, shared: null, saved_at: null, owner_handle: rahim.user.handle, senders: 1 });
    const p = l.items.find((i) => i.slug === priv)!;
    expect(p).toMatchObject({ sent: null, unread: true, privacy: "private" }); // shares are unread until opened
    expect(p.shared.by_handle).toBe(tanvir.user.handle);
    const b = l.items.find((i) => i.slug === both)!;
    expect(b.sent.message).toBe("Thoughts?");
    expect(b.saved_at).toBeNumber();
    expect(b.mine).toBe(false);
  });

  it("filters by tab", async () => {
    const me = await signup("lib-tabs");
    const other = await signup("lib-other");
    const sent = await paste(other);
    await send(other, sent, me);
    const priv = await paste(other, { privacy: "private" });
    await share(other, priv, me);
    const kept = await paste(other);
    await save(me, kept);
    const mine = await paste(me);
    await save(me, mine); // your own saved pastes are in the library too

    expect((await slugs(me, "view=unread")).sort()).toEqual([sent, priv].sort());
    expect((await slugs(me, "view=shared")).sort()).toEqual([sent, priv].sort());
    expect((await slugs(me, "view=saved")).sort()).toEqual([kept, mine].sort());
    expect((await call("GET", "/api/library?view=nope", undefined, me.token)).status).toBe(400);
  });

  it("filters by title, owner or sender handle, and pages", async () => {
    const me = await signup("lib-q");
    const sender = await signup("lib-sender");
    const owner = await signup("lib-owner");
    const a = await paste(owner, { title: "Grafana alert rules" });
    await send(sender, a, me);
    await save(me, a);
    await backdate(a, 50);
    const b = await paste(owner, { title: "nginx gzip" });
    await save(me, b);

    expect(await slugs(me, "q=grafana")).toEqual([a]);
    expect(await slugs(me, `q=@${sender.user.handle}`)).toEqual([a]);
    expect((await slugs(me, `q=${owner.user.handle}`)).length).toBe(2);
    const filtered = await library(me, "q=zzz-nothing");
    expect(filtered.items).toEqual([]);
    expect(filtered.counts.all).toBe(2); // counts ignore q

    const p1 = await library(me, "limit=1");
    expect(p1.items.map((i) => i.slug)).toEqual([b]);
    expect(p1).toMatchObject({ total: 2, has_more: true });
    const p2 = await library(me, "limit=1&page=2");
    expect(p2.items.map((i) => i.slug)).toEqual([a]);
    expect(p2.has_more).toBe(false);
  });

  it("shows only your own library", async () => {
    const me = await signup("lib-mine");
    const other = await signup("lib-nosy");
    const s = await paste(other);
    await save(other, s);
    await send(other, await paste(other), me);
    expect(await slugs(me, "view=saved")).toEqual([]);
    expect(await slugs(me)).toEqual([]); // nothing of yours, nothing saved
    expect(await slugs(other, "view=saved")).toEqual([s]);
  });

  it("drops pastes you can no longer view", async () => {
    const me = await signup("lib-lost");
    const owner = await signup("lib-owner2");
    const s = await paste(owner);
    await send(owner, s, me);
    await save(me, s);
    expect(await slugs(me)).toEqual([s]);
    expect((await call("PATCH", `/api/documents/${s}`, { privacy: "private" }, owner.token)).status).toBe(200);
    const l = await library(me);
    expect(l.items).toEqual([]);
    expect(l.counts.unread).toBe(0);
    expect(await unread(me)).toBe(0);
  });

  it("counts several senders of one paste once, and stays unread until every send is read", async () => {
    const me = await signup("lib-many");
    const a = await signup("lib-a");
    const b = await signup("lib-b");
    const s = await paste(a);
    await send(a, s, me, "first");
    await backdate(s, 60);
    await send(b, s, me, "second");
    const [item] = (await library(me, "view=shared")).items;
    expect(item).toMatchObject({ senders: 2, unread: true });
    expect(item.sent).toMatchObject({ by_handle: b.user.handle, message: "second" });
    expect(await unread(me)).toBe(1);
  });
});

describe("library: All tab (your pastes, saved first)", () => {
  /** Set a paste's last change (updated_at) to `ago` seconds in the past. */
  const changedAgo = async (slug: string, ago: number) =>
    db.prepare("UPDATE documents SET updated_at = unixepoch() - ? WHERE slug = ?").run(ago, slug);

  it("lists your own pastes by last change, with saved pastes on top", async () => {
    const me = await signup("lib-own");
    const other = await signup("lib-own-other");
    const old = await paste(me, { title: "Old notes" });
    await changedAgo(old, 500);
    const priv = await paste(me, { title: "Private draft", privacy: "private" });
    await changedAgo(priv, 300);
    const fresh = await paste(me, { title: "Fresh" });
    const savedMine = await paste(me, { title: "Saved own" });
    await changedAgo(savedMine, 900);
    await save(me, savedMine);
    await backdate(savedMine, 100);
    const savedTheirs = await paste(other, { title: "Their snippet" });
    await save(me, savedTheirs);

    const l = await library(me);
    expect(l.items.map((i) => i.slug)).toEqual([savedTheirs, savedMine, fresh, priv, old]);
    expect(l.counts.all).toBe(5);
    expect(l.items.find((i) => i.slug === priv)).toMatchObject({ mine: true, privacy: "private", saved_at: null });
    expect(l.items.find((i) => i.slug === savedTheirs)!.mine).toBe(false);
  });

  it("leaves out pastes only sent or shared with you; they stay under Shared and Unread", async () => {
    const me = await signup("lib-own-in");
    const other = await signup("lib-own-from");
    const mine = await paste(me);
    const sent = await paste(other);
    await send(other, sent, me);
    const priv = await paste(other, { privacy: "private" });
    await share(other, priv, me);

    expect(await slugs(me)).toEqual([mine]);
    expect((await slugs(me, "view=shared")).sort()).toEqual([sent, priv].sort());
    expect((await slugs(me, "view=unread")).sort()).toEqual([sent, priv].sort());
  });

  it("never shows someone else's pastes you didn't save, and filters your own by title", async () => {
    const me = await signup("lib-own-q");
    const other = await signup("lib-own-nosy");
    await paste(other, { title: "Other private", privacy: "private" });
    await paste(other, { title: "Other public" });
    const a = await paste(me, { title: "Kafka consumer" });
    await paste(me, { title: "Redis cache" });

    expect((await slugs(me)).length).toBe(2);
    expect(await slugs(me, "q=kafka")).toEqual([a]);
    expect(await slugs(me, "q=other")).toEqual([]);
  });
});

describe("library: Shared tab (unread first)", () => {
  it("puts unread sends on top, newest first, then the rest newest first; opening one moves it down", async () => {
    const me = await signup("lib-sh");
    const other = await signup("lib-sh-from");
    const oldUnread = await paste(other);
    await send(other, oldUnread, me);
    await backdate(oldUnread, 400);
    const priv = await paste(other, { privacy: "private" });
    await share(other, priv, me);
    await backdate(priv, 300);
    await call("GET", `/api/documents/${priv}`, undefined, me.token); // opened → read
    const read = await paste(other);
    await send(other, read, me);
    await backdate(read, 200);
    await call("GET", `/api/documents/${read}`, undefined, me.token); // opened → read
    const newUnread = await paste(other);
    await send(other, newUnread, me);

    expect(await slugs(me, "view=shared")).toEqual([newUnread, oldUnread, read, priv]);
    const l = await library(me, "view=shared");
    expect(l.counts).toMatchObject({ shared: 4, unread: 2 });

    await call("GET", `/api/documents/${newUnread}`, undefined, me.token);
    expect(await slugs(me, "view=shared")).toEqual([oldUnread, newUnread, read, priv]);
  });
});

describe("library: read state", () => {
  it("a private share is unread (badge) until opened, then read; read-all clears shares too", async () => {
    const me = await signup("lib-shr");
    const owner = await signup("lib-shr-own");
    const a = await paste(owner, { privacy: "private" });
    await share(owner, a, me);
    const b = await paste(owner, { privacy: "private" });
    await share(owner, b, me);
    expect(await unread(me)).toBe(2);
    expect((await library(me, "view=shared")).items.every((i) => i.unread)).toBe(true);

    await call("GET", `/api/documents/${a}?count_view=0`, undefined, me.token); // Mux load: not read
    expect(await unread(me)).toBe(2);
    await call("GET", `/api/documents/${a}`, undefined, me.token);
    expect(await unread(me)).toBe(1);
    expect((await library(me, "view=shared")).items.find((i) => i.slug === a)!.unread).toBe(false);

    const r = await call("POST", "/api/library/read-all", undefined, me.token);
    expect(r.data.updated).toBe(1);
    expect(await unread(me)).toBe(0);
    // The bell only counts sends and comments; a private share never rings it.
    expect((await call("GET", "/api/sends/unread-count", undefined, me.token)).data.count).toBe(0);
  });

  it("the owner opening a shared paste doesn't read it for you; losing access drops the badge", async () => {
    const me = await signup("lib-both");
    const owner = await signup("lib-both-own");
    const s = await paste(owner, { privacy: "private" });
    await share(owner, s, me);
    await call("GET", `/api/documents/${s}`, undefined, owner.token);
    expect(await unread(me)).toBe(1);
    // Losing access drops the badge.
    expect((await call("DELETE", `/api/documents/${s}`, undefined, owner.token)).status).toBe(200);
    expect(await unread(me)).toBe(0);
  });

  it("opening a paste marks its sends read, but only for the person opening it", async () => {
    const me = await signup("lib-read");
    const bob = await signup("lib-bob");
    const sender = await signup("lib-s");
    const s = await paste(sender);
    await send(sender, s, me);
    await send(sender, s, bob);
    expect(await unread(me)).toBe(1);

    // Loading without counting a view (Mux panes) doesn't read it; /seen does.
    await call("GET", `/api/documents/${s}?count_view=0`, undefined, me.token);
    expect(await unread(me)).toBe(1);
    await call("GET", `/api/documents/${s}`, undefined, me.token);
    expect(await unread(me)).toBe(0);
    expect((await library(me, "view=shared")).items[0].unread).toBe(false);
    expect(await unread(bob)).toBe(1);

    await call("POST", `/api/documents/${s}/seen`, undefined, bob.token);
    expect(await unread(bob)).toBe(0);
  });

  it("read-all marks sends read and leaves other notifications alone", async () => {
    const me = await signup("lib-all");
    const other = await signup("lib-o");
    await send(other, await paste(other), me);
    await send(other, await paste(other), me);
    // A comment notification on my paste stays unread.
    const mine = await paste(me);
    expect((await call("POST", `/api/documents/${mine}/comments`, { body: "hi" }, other.token)).status).toBe(201);

    expect(await unread(me)).toBe(2);
    const r = await call("POST", "/api/library/read-all", undefined, me.token);
    expect(r.data).toMatchObject({ ok: true, updated: 2 });
    expect(await unread(me)).toBe(0);
    expect((await call("GET", "/api/sends/unread-count", undefined, me.token)).data.count).toBe(1);
    expect((await call("POST", "/api/library/read-all", undefined, me.token)).data.updated).toBe(0);
  });
});
