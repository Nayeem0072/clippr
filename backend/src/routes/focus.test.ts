/**
 * Integration tests for the focus list (/api/focus, lib/focus.ts) through the real app.
 */
import { describe, it, expect } from "bun:test";
import { db } from "../db/client.js";
import { call, signup, signupWithToken, tool, uid, type Json } from "../test/helpers.js";

type User = Awaited<ReturnType<typeof signup>>;

const focus = async (u: User, limit?: number) => {
  const r = await call("GET", `/api/focus${limit ? `?limit=${limit}` : ""}`, undefined, u.token);
  expect(r.status).toBe(200);
  return r.data.items as Json[];
};
const slugs = async (u: User) => (await focus(u)).map((i) => i.slug);
const paste = async (u: User, body: Json = {}) => {
  const r = await call("POST", "/api/documents", { title: "T", content: "x", privacy: "private", ...body }, u.token);
  expect(r.status).toBe(201);
  return r.data.slug as string;
};
const open = (u: User, slug: string) => call("GET", `/api/documents/${slug}`, undefined, u.token);
/** Move a user's recorded activity back in time. */
const backdate = (u: User, seconds: number) =>
  db.prepare("UPDATE document_activity SET at = at - ? WHERE user_id = ?").run(seconds, u.user.id);
const docId = async (slug: string) =>
  (await db.query<{ id: number }, [string]>("SELECT id FROM documents WHERE slug = ?").get(slug))!.id;

async function groupWith(owner: User, member: User) {
  const slug = `focus-${uid()}`;
  expect((await call("POST", "/api/groups", { slug, name: "Focus Group" }, owner.token)).status).toBe(201);
  const inv = await call("POST", `/api/groups/${slug}/invites`, {}, owner.token);
  expect((await call("POST", `/api/groups/join/${inv.data.code}`, undefined, member.token)).status).toBe(200);
  const g = await call("GET", `/api/groups/${slug}`, undefined, owner.token);
  return { slug, id: g.data.group.id as number };
}

describe("focus list: ranking", () => {
  it("is empty for a new user and needs auth", async () => {
    const u = await signup("fresh");
    expect(await focus(u)).toEqual([]);
    expect((await call("GET", "/api/focus")).status).toBe(401);
  });

  it("lists pastes the user created, edited and opened; editing outranks a single view", async () => {
    const alice = await signup("fa");
    const bob = await signup("fb");
    const bobs = await paste(bob, { privacy: "public", title: "Bob's" });
    await db.prepare("UPDATE document_activity SET at = at - 60 WHERE user_id = ?").run(bob.user.id);
    expect(await open(alice, bobs)).toMatchObject({ status: 200 });
    const mine = await paste(alice, { title: "Mine" });
    await call("PATCH", `/api/documents/${mine}`, { content: "y" }, alice.token);

    const items = await focus(alice);
    expect(items.map((i) => i.slug)).toEqual([mine, bobs]);
    expect(items[1].reasons.views_7d).toBe(1);
    expect(items[0].score).toBeGreaterThan(items[1].score);
  });

  it("counts repeat opens within 30 minutes once", async () => {
    const alice = await signup("fr");
    const slug = await paste(alice);
    await open(alice, slug);
    await open(alice, slug);
    await open(alice, slug);
    expect((await focus(alice))[0].reasons.views_7d).toBe(1);
    await backdate(alice, 3600);
    await open(alice, slug);
    expect((await focus(alice))[0].reasons.views_7d).toBe(2);
  });

  it("polling /latest doesn't count as opening", async () => {
    const alice = await signup("fp");
    const owner = await signup("fo");
    const slug = await paste(owner, { privacy: "public" });
    await call("GET", `/api/documents/${slug}/latest?since=0`, undefined, alice.token);
    expect(await focus(alice)).toEqual([]);
  });

  it("fades: activity from a month ago is gone, a week ago ranks below today", async () => {
    const alice = await signup("fd");
    const old = await paste(alice, { title: "Old" });
    await backdate(alice, 30 * 86400);
    expect(await focus(alice)).toEqual([]);

    const week = await paste(alice, { title: "Week" });
    await backdate(alice, 7 * 86400);
    const today = await paste(alice, { title: "Today" });
    await open(alice, today);
    expect(await slugs(alice)).toEqual([today, week]);
    expect(await slugs(alice)).not.toContain(old);
  });

  it("an @mention or reply brings a paste into focus", async () => {
    const alice = await signup("fm");
    const carol = await signup("fc");
    const slug = await paste(alice, { privacy: "public" });
    const r = await call("POST", `/api/documents/${slug}/comments`, { body: `@${carol.user.handle} can you check this?` }, alice.token);
    expect(r.status).toBe(201);
    const items = await focus(carol);
    expect(items.map((i) => i.slug)).toEqual([slug]);
    expect(items[0].reasons.new_comments).toBe(1);
  });
});

describe("focus list: teammates", () => {
  it("shows a teammate's edits and comments, and clears 'changed' once the user looks again", async () => {
    const alice = await signup("ta");
    const bob = await signup("tb");
    const g = await groupWith(alice, bob);
    const slug = await paste(alice, { privacy: "group", group_id: g.id, title: "Shared" });
    await backdate(alice, 600);

    expect((await call("PATCH", `/api/documents/${slug}`, { content: "bob's change" }, bob.token)).status).toBe(200);
    expect((await call("POST", `/api/documents/${slug}/comments`, { body: "done" }, bob.token)).status).toBe(201);

    let item = (await focus(alice)).find((i) => i.slug === slug)!;
    expect(item.reasons.last_other).toMatchObject({ handle: bob.user.handle });
    expect(item.reasons.updated_since_seen).toBe(true);
    expect(item.reasons.new_comments).toBe(1);

    await open(alice, slug);
    item = (await focus(alice)).find((i) => i.slug === slug)!;
    expect(item.reasons.updated_since_seen).toBe(false);
    expect(item.reasons.new_comments).toBe(0);
  });

  it("never shows teammates' views", async () => {
    const alice = await signup("tv");
    const bob = await signup("tw");
    const slug = await paste(alice, { privacy: "public" });
    await open(bob, slug);
    const item = (await focus(alice))[0];
    expect(item.reasons.last_other).toBeNull();
  });

  it("drops a group paste once the user leaves the group", async () => {
    const alice = await signup("tl");
    const bob = await signup("tm");
    const g = await groupWith(alice, bob);
    const slug = await paste(alice, { privacy: "group", group_id: g.id });
    await open(bob, slug);
    expect(await slugs(bob)).toContain(slug);
    expect((await call("POST", `/api/groups/${g.slug}/leave`, undefined, bob.token)).status).toBe(200);
    expect(await slugs(bob)).not.toContain(slug);
  });

  it("never includes someone else's private paste", async () => {
    const alice = await signup("tp");
    const bob = await signup("tq");
    const secret = await paste(alice);
    expect((await open(bob, secret)).status).toBe(403);
    expect(await slugs(bob)).not.toContain(secret);
  });
});

describe("focus list: pins", () => {
  it("pins to the top, reports the pin, and unpins idempotently", async () => {
    const alice = await signup("pa");
    const a = await paste(alice, { title: "A" });
    await backdate(alice, 2 * 86400);
    const b = await paste(alice, { title: "B" });
    expect(await slugs(alice)).toEqual([b, a]);

    const until = Math.floor(Date.now() / 1000) + 86400;
    const put = await call("PUT", `/api/focus/pins/${a}`, { expires_at: until }, alice.token);
    expect(put.status).toBe(200);
    expect(put.data).toEqual({ pinned: true, expires_at: until });

    const items = await focus(alice);
    expect(items.map((i) => i.slug)).toEqual([a, b]);
    expect(items[0].pin.expires_at).toBe(until);
    expect((await call("GET", `/api/focus/pins/${a}`, undefined, alice.token)).data).toEqual({ pinned: true, expires_at: until });

    expect((await call("DELETE", `/api/focus/pins/${a}`, undefined, alice.token)).status).toBe(200);
    expect((await call("DELETE", `/api/focus/pins/${a}`, undefined, alice.token)).status).toBe(200);
    expect((await call("GET", `/api/focus/pins/${a}`, undefined, alice.token)).data.pinned).toBe(false);
    expect(await slugs(alice)).toEqual([b, a]);
  });

  it("keeps a pin without an expiry even after activity fades", async () => {
    const alice = await signup("pf");
    const a = await paste(alice);
    expect((await call("PUT", `/api/focus/pins/${a}`, { expires_at: null }, alice.token)).status).toBe(200);
    await backdate(alice, 60 * 86400);
    const items = await focus(alice);
    expect(items.map((i) => i.slug)).toEqual([a]);
    expect(items[0].pin.expires_at).toBeNull();
  });

  it("drops an expired pin", async () => {
    const alice = await signup("pe");
    const a = await paste(alice);
    await call("PUT", `/api/focus/pins/${a}`, { expires_at: Math.floor(Date.now() / 1000) + 60 }, alice.token);
    await db.prepare("UPDATE document_pins SET expires_at = unixepoch() - 1 WHERE user_id = ?").run(alice.user.id);
    await backdate(alice, 60 * 86400);
    expect(await focus(alice)).toEqual([]);
    expect((await call("GET", `/api/focus/pins/${a}`, undefined, alice.token)).data.pinned).toBe(false);
    const left = await db.query<{ n: number }, [number]>("SELECT COUNT(*) AS n FROM document_pins WHERE doc_id = ?").get(await docId(a));
    expect(left!.n).toBe(0);
  });

  it("validates expiry and access", async () => {
    const alice = await signup("pv");
    const bob = await signup("pw");
    const a = await paste(alice);
    const now = Math.floor(Date.now() / 1000);
    expect((await call("PUT", `/api/focus/pins/${a}`, { expires_at: now - 10 }, alice.token)).status).toBe(400);
    expect((await call("PUT", `/api/focus/pins/${a}`, { expires_at: now + 400 * 86400 }, alice.token)).status).toBe(400);
    expect((await call("PUT", `/api/focus/pins/${a}`, { expires_at: "soon" }, alice.token)).status).toBe(400);
    expect((await call("PUT", `/api/focus/pins/${a}`, { expires_at: null }, bob.token)).status).toBe(403);
    expect((await call("PUT", `/api/focus/pins/nope-${uid()}`, { expires_at: null }, alice.token)).status).toBe(404);
    expect((await call("PUT", `/api/focus/pins/${a}`, { expires_at: null })).status).toBe(401);
  });

  it("a pin on a paste the user lost access to doesn't show", async () => {
    const alice = await signup("pl");
    const bob = await signup("pm");
    const g = await groupWith(alice, bob);
    const slug = await paste(alice, { privacy: "group", group_id: g.id });
    expect((await call("PUT", `/api/focus/pins/${slug}`, { expires_at: null }, bob.token)).status).toBe(200);
    await call("POST", `/api/groups/${g.slug}/leave`, undefined, bob.token);
    expect(await slugs(bob)).not.toContain(slug);
  });
});

describe("focus list: MCP", () => {
  it("list_focus explains why each paste is there", async () => {
    const alice = await signupWithToken("ma");
    expect((await tool(alice.pat, "list_focus")).text).toContain("Nothing in focus yet");
    const slug = await paste(alice, { title: "Roadmap" });
    await open(alice, slug);
    await call("PUT", `/api/focus/pins/${slug}`, { expires_at: null }, alice.token);
    const r = await tool(alice.pat, "list_focus", { limit: 5 });
    expect(r.isError).toBe(false);
    expect(r.text).toContain(`Roadmap — slug ${slug}`);
    expect(r.text).toContain("pinned");
    expect(r.text).toContain("opened 1× this week");
  });
});

describe("focus list: views that don't come from opening a paste", () => {
  it("?count_view=0 loads a paste without counting a view anywhere", async () => {
    const alice = await signup("cv");
    const owner = await signup("cw");
    const slug = await paste(owner, { privacy: "public" });
    const before = (await db.query<{ view_count: number }, [string]>("SELECT view_count FROM documents WHERE slug = ?").get(slug))!.view_count;
    const r = await call("GET", `/api/documents/${slug}?count_view=0`, undefined, alice.token);
    expect(r.status).toBe(200);
    expect(r.data.doc.slug).toBe(slug);
    expect(await focus(alice)).toEqual([]);
    const after = (await db.query<{ view_count: number }, [string]>("SELECT view_count FROM documents WHERE slug = ?").get(slug))!.view_count;
    expect(after).toBe(before);
  });

  it("still enforces access with ?count_view=0", async () => {
    const alice = await signup("cx");
    const bob = await signup("cy");
    const secret = await paste(alice);
    expect((await call("GET", `/api/documents/${secret}?count_view=0`, undefined, bob.token)).status).toBe(403);
  });

  it("POST /:slug/seen counts a view, folding repeats within 30 minutes", async () => {
    const alice = await signup("sa");
    const owner = await signup("sb");
    const slug = await paste(owner, { privacy: "public" });
    expect((await call("POST", `/api/documents/${slug}/seen`, undefined, alice.token)).status).toBe(200);
    await call("POST", `/api/documents/${slug}/seen`, undefined, alice.token);
    const items = await focus(alice);
    expect(items.map((i) => i.slug)).toEqual([slug]);
    expect(items[0].reasons.views_7d).toBe(1);
    // Doesn't count as a public view.
    expect((await db.query<{ view_count: number }, [string]>("SELECT view_count FROM documents WHERE slug = ?").get(slug))!.view_count).toBe(0);
  });

  it("POST /:slug/seen needs access and a session", async () => {
    const alice = await signup("sc");
    const bob = await signup("sd");
    const secret = await paste(alice);
    expect((await call("POST", `/api/documents/${secret}/seen`, undefined, bob.token)).status).toBe(403);
    expect((await call("POST", `/api/documents/nope-${uid()}/seen`, undefined, bob.token)).status).toBe(404);
    expect((await call("POST", `/api/documents/${secret}/seen`)).status).toBe(401);
  });
});

describe("focus list: activity behind each paste", () => {
  it("lists the user's own events and teammates' edits, comments and mentions, newest first", async () => {
    const alice = await signup("aa");
    const bob = await signup("ab");
    const g = await groupWith(alice, bob);
    const slug = await paste(alice, { privacy: "group", group_id: g.id, title: "Shared" });
    await backdate(alice, 600); // Alice created it 10 min ago
    await open(bob, slug); // a teammate's view: never shown
    await call("PATCH", `/api/documents/${slug}`, { content: "bob's change" }, bob.token);
    await db.prepare("UPDATE document_activity SET at = at - 60 WHERE user_id = ?").run(bob.user.id);
    await call("POST", `/api/documents/${slug}/comments`, { body: `@${alice.user.handle} take a look` }, bob.token);

    const item = (await focus(alice)).find((i) => i.slug === slug)!;
    const events = item.activity.events.map((e: Json) => `${e.by ?? "you"} ${e.kind}`);
    expect(events).toHaveLength(4);
    expect(events).toContain("you edit");
    expect(events).toContain(`${bob.user.handle} edit`);
    expect(events).toContain(`${bob.user.handle} comment`);
    expect(events).toContain(`${bob.user.handle} mention`);
    expect(events.some((e: string) => e.endsWith(" view") && !e.startsWith("you"))).toBe(false);
    expect(events[events.length - 1]).toBe("you edit"); // the oldest
    const ats = item.activity.events.map((e: Json) => e.at);
    expect([...ats].sort((x, y) => y - x)).toEqual(ats);
    expect(item.activity.total).toBe(events.length);
  });

  it("counts the events per day for the activity strip: yours and others', today last", async () => {
    const alice = await signup("af");
    const bob = await signup("ag");
    const g = await groupWith(alice, bob);
    const slug = await paste(alice, { privacy: "group", group_id: g.id });
    await backdate(alice, 2 * 86400 + 60); // created 2 days ago
    await open(alice, slug); // opened today
    await call("PATCH", `/api/documents/${slug}`, { content: "bob's change" }, bob.token);

    const { days } = (await focus(alice)).find((i) => i.slug === slug)!.activity;
    expect(days.you).toHaveLength(21);
    expect(days.team).toHaveLength(21);
    expect(days.you[20]).toBe(1);
    expect(days.you[18]).toBe(1);
    expect(days.team[20]).toBe(1);
    expect(days.you.reduce((a: number, b: number) => a + b, 0)).toBe(2);
    expect(days.team.reduce((a: number, b: number) => a + b, 0)).toBe(1);
  });

  it("lists at most 6 events but counts them all", async () => {
    const alice = await signup("ac");
    const slug = await paste(alice);
    for (let i = 0; i < 8; i++) {
      await open(alice, slug);
      await backdate(alice, 3600); // a new 30-minute session each time
    }
    const item = (await focus(alice))[0];
    expect(item.activity.events).toHaveLength(6);
    expect(item.activity.total).toBe(9); // 8 views + creating it
    // The strip counts every event, not just the 6 listed.
    expect(item.activity.days.you.reduce((a: number, b: number) => a + b, 0)).toBe(9);
  });

  it("shows a reply Claude posted for the user as Claude's", async () => {
    const alice = await signupWithToken("ad");
    const bob = await signup("ae");
    const slug = await paste(alice, { privacy: "public" });
    const c = await call("POST", `/api/documents/${slug}/comments`, { body: "@claude summarise this" }, bob.token);
    await tool(alice.pat, "add_comment", { slug, body: "Done.", reply_to: c.data.comment.id });
    const item = (await focus(alice)).find((i) => i.slug === slug)!;
    expect(item.activity.events.some((e: Json) => e.by === "claude" && e.kind === "reply")).toBe(true);
  });
});

describe("focus list: preview", () => {
  it("gives the first non-blank lines of a code paste, at most 5, each cut to 120 characters", async () => {
    const alice = await signup("pa");
    const long = "y".repeat(200);
    await paste(alice, { language: "typescript", content: `line 1\n\n   \n${long}\nline 3\nline 4\nline 5\nline 6` });
    const [item] = await focus(alice);
    expect(item.preview).toEqual(["line 1", "y".repeat(120), "line 3", "line 4", "line 5"]);
  });

  it("shows checklist item text and typed sheet values, never their raw content", async () => {
    const alice = await signup("pb");
    const list = await paste(alice, { language: "checklist", content: "- [x] Ship it\n- [ ] Tell the team" });
    const sheet = await paste(alice, {
      language: "sheet",
      content: JSON.stringify({ type: "clippr-sheet", version: 1, header: true, rows: [["Name", "Cost"], ["Hosting", "=1+1"]] }),
    });
    const items = await focus(alice);
    expect(items.find((i) => i.slug === list)!.preview).toEqual(["Ship it", "Tell the team"]);
    const rows = items.find((i) => i.slug === sheet)!.preview;
    expect(rows).toEqual(["Name\tCost", "Hosting"]);
  });

  it("is empty for a blank paste", async () => {
    const alice = await signup("pc");
    await paste(alice, { language: "markdown", blank: true });
    expect((await focus(alice))[0].preview).toEqual([]);
  });

  it("never shows a paste, or its preview, once the user can't view it", async () => {
    const alice = await signup("pd");
    const bob = await signup("pe");
    const g = await groupWith(bob, alice);
    const slug = await paste(bob, { privacy: "group", group_id: g.id, content: "team secret" });
    await open(alice, slug);
    expect((await focus(alice)).find((i) => i.slug === slug)!.preview).toEqual(["team secret"]);

    await call("PATCH", `/api/documents/${slug}`, { privacy: "private", group_id: null }, bob.token);
    const after = await focus(alice);
    expect(after.some((i) => i.slug === slug)).toBe(false);
    expect(JSON.stringify(after)).not.toContain("team secret");
  });
});
