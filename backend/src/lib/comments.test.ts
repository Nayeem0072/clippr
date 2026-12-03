import { describe, it, expect, beforeAll } from "bun:test";
import { call, signupWithToken, tool, uid, type Json } from "../test/helpers.js";
import { mentionedHandles, mentionsClaude } from "./comments.js";

describe("mention parsing", () => {
  it("finds @claude as a word only", () => {
    expect(mentionsClaude("@claude add an item")).toBe(true);
    expect(mentionsClaude("hey @Claude, please")).toBe(true);
    expect(mentionsClaude("mail me at bob@claude.ai")).toBe(false);
    expect(mentionsClaude("@claudette")).toBe(false);
    expect(mentionsClaude("@claude-bot")).toBe(false);
  });
  it("lists other handles, not emails or @claude", () => {
    expect(mentionedHandles("cc @Alice-1 and @bob2, not x@carol.com or @claude").sort()).toEqual(["alice-1", "bob2"]);
    expect(mentionedHandles("@ab is too short")).toEqual([]);
  });
});

let ann: Awaited<ReturnType<typeof signupWithToken>>;
let ben: Awaited<ReturnType<typeof signupWithToken>>;
let cat: Awaited<ReturnType<typeof signupWithToken>>;
const h = (u: { user: Json }) => u.user.handle as string;

beforeAll(async () => {
  ann = await signupWithToken("ann");
  ben = await signupWithToken("ben");
  cat = await signupWithToken("cat");
});

async function paste(token: string, body: Json = {}) {
  const r = await call("POST", "/api/documents", { title: "Doc", content: "x", ...body }, token);
  expect(r.status).toBe(201);
  return r.data.slug as string;
}
const comments = (slug: string, token?: string) => call("GET", `/api/documents/${slug}/comments`, undefined, token);
const post = (slug: string, token: string, body: Json) => call("POST", `/api/documents/${slug}/comments`, body, token);
const notifications = async (token: string) =>
  (await call("GET", "/api/sends/notifications", undefined, token)).data.notifications.filter((n: Json) => n.type === "comment");

describe("comments (REST)", () => {
  it("anyone signed in can comment on a public paste; threads are one level deep", async () => {
    const slug = await paste(ann.token);
    const c1 = await post(slug, ben.token, { body: "  Looks good  " });
    expect(c1.status).toBe(201);
    expect(c1.data.comment).toMatchObject({ body: "Looks good", parent_id: null, via: "web", author: { handle: h(ben) } });

    const r1 = await post(slug, ann.token, { body: "thanks", parent_id: c1.data.comment.id });
    const r2 = await post(slug, cat.token, { body: "+1", parent_id: r1.data.comment.id }); // reply to a reply
    expect(r2.data.comment.parent_id).toBe(c1.data.comment.id);

    const list = await comments(slug);
    expect(list.status).toBe(200);
    expect(list.data.comments.map((c: Json) => c.body)).toEqual(["Looks good", "thanks", "+1"]);
    expect(list.data.can_comment).toBe(false); // signed out
    expect((await comments(slug, ben.token)).data).toMatchObject({ can_comment: true, can_moderate: false });
    expect((await comments(slug, ann.token)).data.can_moderate).toBe(true);
  });

  it("validates input", async () => {
    const slug = await paste(ann.token);
    expect((await post(slug, ben.token, { body: "  " })).status).toBe(400);
    expect((await post(slug, ben.token, { body: "x".repeat(4001) })).status).toBe(400);
    expect((await post(slug, ben.token, { body: "hi", parent_id: 999999 })).status).toBe(404);
    const other = await paste(ann.token);
    const c = await post(other, ben.token, { body: "elsewhere" });
    expect((await post(slug, ben.token, { body: "hi", parent_id: c.data.comment.id })).status).toBe(404);
    expect((await call("POST", `/api/documents/${slug}/comments`, { body: "anon" })).status).toBe(401);
    expect((await post("no-such-paste", ben.token, { body: "hi" })).status).toBe(404);
  });

  it("private pastes: only people who can view them see or add comments", async () => {
    const slug = await paste(ann.token, { privacy: "private" });
    expect((await post(slug, ben.token, { body: "sneaky" })).status).toBe(404);
    expect((await comments(slug, ben.token)).status).toBe(403);
    await call("POST", `/api/documents/${slug}/shares`, { handle_or_email: h(ben) }, ann.token);
    expect((await post(slug, ben.token, { body: "now I can" })).status).toBe(201);
  });

  it("edit is author-only; resolve and delete are author or editors", async () => {
    const slug = await paste(ann.token);
    const c = (await post(slug, ben.token, { body: "typo" })).data.comment;
    expect((await call("PATCH", `/api/comments/${c.id}`, { body: "fixed" }, cat.token)).status).toBe(403);
    expect((await call("PATCH", `/api/comments/${c.id}`, { body: "fixed" }, ann.token)).status).toBe(403);
    const e = await call("PATCH", `/api/comments/${c.id}`, { body: "fixed @claude" }, ben.token);
    expect(e.data.comment).toMatchObject({ body: "fixed @claude", mentions_claude: 1 });
    expect(e.data.comment.edited_at).not.toBeNull();

    expect((await call("POST", `/api/comments/${c.id}/resolve`, {}, cat.token)).status).toBe(403);
    const res = await call("POST", `/api/comments/${c.id}/resolve`, {}, ann.token);
    expect(res.data.comment.resolved_at).not.toBeNull();
    expect(res.data.comment.resolver_handle).toBe(h(ann));
    // a reply reopens the thread
    await post(slug, cat.token, { body: "one more thing", parent_id: c.id });
    expect((await comments(slug, ann.token)).data.comments[0].resolved_at).toBeNull();
    // resolving through a reply resolves the thread
    const reply = (await comments(slug, ann.token)).data.comments[1];
    await call("POST", `/api/comments/${reply.id}/resolve`, {}, ann.token);
    expect((await comments(slug, ann.token)).data.comments[0].resolved_at).not.toBeNull();
    await call("POST", `/api/comments/${c.id}/resolve`, { resolved: false }, ben.token);
    expect((await comments(slug, ann.token)).data.comments[0].resolved_at).toBeNull();

    expect((await call("DELETE", `/api/comments/${c.id}`, undefined, cat.token)).status).toBe(403);
    expect((await call("DELETE", `/api/comments/${c.id}`, undefined, ann.token)).status).toBe(200);
    expect((await comments(slug, ann.token)).data.comments).toEqual([]); // replies went with it
    expect((await call("DELETE", `/api/comments/${c.id}`, undefined, ann.token)).status).toBe(404);
  });

  it("notifies the owner, the thread starter and @mentioned people who can see the paste", async () => {
    const slug = await paste(ann.token, { title: `Notify ${uid()}` });
    const before = (await call("GET", "/api/sends/unread-count", undefined, ann.token)).data.count;
    const c = (await post(slug, ben.token, { body: `hey @${h(cat)} look` })).data.comment;
    expect((await notifications(ann.token)).find((n: Json) => n.comment_id === c.id)).toMatchObject({ reason: "comment", sender_handle: h(ben), doc_slug: slug });
    expect((await notifications(cat.token)).find((n: Json) => n.comment_id === c.id)?.reason).toBe("mention");
    expect((await notifications(ben.token)).find((n: Json) => n.comment_id === c.id)).toBeUndefined();
    expect((await call("GET", "/api/sends/unread-count", undefined, ann.token)).data.count).toBe(before + 1);

    const r = (await post(slug, ann.token, { body: "reply", parent_id: c.id })).data.comment;
    expect((await notifications(ben.token)).find((n: Json) => n.comment_id === r.id)?.reason).toBe("reply");
    expect((await notifications(ann.token)).find((n: Json) => n.comment_id === r.id)).toBeUndefined();

    const n = (await notifications(ann.token)).find((x: Json) => x.comment_id === c.id);
    await call("PATCH", `/api/comments/notifications/${n.id}/read`, undefined, ann.token);
    expect((await notifications(ann.token)).find((x: Json) => x.comment_id === c.id).read_at).not.toBeNull();

    // mentions of people who can't see a private paste don't notify them
    const priv = await paste(ann.token, { privacy: "private" });
    const pc = (await post(priv, ann.token, { body: `@${h(cat)} secret` })).data.comment;
    expect((await notifications(cat.token)).find((x: Json) => x.comment_id === pc.id)).toBeUndefined();

    await call("PATCH", "/api/sends/read-all", undefined, cat.token);
    expect((await notifications(cat.token)).every((x: Json) => x.read_at !== null)).toBe(true);
  });

  it("notifies everyone who has written in the thread, not just its starter", async () => {
    const slug = await paste(ann.token, { title: `Thread ${uid()}` });
    const root = (await post(slug, ben.token, { body: "question" })).data.comment;
    await post(slug, cat.token, { body: "me too", parent_id: root.id });
    const r = (await post(slug, ann.token, { body: "answer", parent_id: root.id })).data.comment;
    expect((await notifications(ben.token)).find((n: Json) => n.comment_id === r.id)?.reason).toBe("reply");
    expect((await notifications(cat.token)).find((n: Json) => n.comment_id === r.id)?.reason).toBe("reply");
    expect((await notifications(ann.token)).find((n: Json) => n.comment_id === r.id)).toBeUndefined();
    // the notification points at the reply itself
    const n = (await notifications(cat.token)).find((x: Json) => x.comment_id === r.id);
    expect(n).toMatchObject({ doc_slug: slug, sender_handle: h(ann), via: "web" });

    // people who lost access to the paste aren't notified
    await call("PATCH", `/api/documents/${slug}`, { privacy: "private" }, ann.token);
    const later = (await post(slug, ann.token, { body: "private now", parent_id: root.id })).data.comment;
    expect((await notifications(cat.token)).find((x: Json) => x.comment_id === later.id)).toBeUndefined();
  });

  it("tells the user when their Claude replies on their comment", async () => {
    const slug = await paste(ann.token, { title: `Claude reply ${uid()}` });
    const req = (await post(slug, ann.token, { body: "@claude plan this" })).data.comment;
    const r = await tool(ann.pat, "add_comment", { slug, body: "Here's a plan", reply_to: req.id });
    expect(r.isError).toBe(false);
    const listed = (await comments(slug, ann.token)).data.comments;
    const reply = listed.find((c: Json) => c.parent_id === req.id);
    const n = (await notifications(ann.token)).find((x: Json) => x.comment_id === reply.id);
    expect(n).toMatchObject({ reason: "reply", via: "claude", read_at: null, doc_slug: slug });

    // a comment the user writes themselves still doesn't notify them
    const own = (await post(slug, ann.token, { body: "thanks", parent_id: req.id })).data.comment;
    expect((await notifications(ann.token)).find((x: Json) => x.comment_id === own.id)).toBeUndefined();
    await call("POST", `/api/comments/${req.id}/resolve`, {}, ann.token); // keep later request counts clean
  });

  it("@claude is a reserved handle", async () => {
    expect((await call("GET", "/api/auth/check-handle?handle=claude")).data.available).toBe(false);
  });
});

describe("comments (MCP)", () => {
  it("finds @claude requests on pastes the user can edit, replies and resolves", async () => {
    const gslug = `cm-${uid()}`;
    const g = await call("POST", "/api/groups", { name: "Comments", slug: gslug }, ann.token);
    const inv = await call("POST", `/api/groups/${gslug}/invites`, { max_uses: 1 }, ann.token);
    await call("POST", `/api/groups/join/${inv.data.code}`, undefined, ben.token);
    const team = await paste(ann.token, { title: "Mail tasks", privacy: "group", group_id: g.data.group.id, language: "checklist", content: "- [ ] SPF" });
    const mine = await paste(ann.token, { title: "Mine" });
    const theirs = await paste(cat.token, { title: "Cat's" });

    const req = (await post(team, ben.token, { body: "@claude add an item for DKIM rotation" })).data.comment;
    await post(mine, cat.token, { body: "@claude summarise this" });
    await post(mine, cat.token, { body: "no request here" });
    await post(theirs, ann.token, { body: "@claude not yours" });

    const annReqs = await tool(ann.pat, "list_comments", { for_claude: true });
    expect(annReqs.text).toContain("2 open @claude requests");
    expect(annReqs.text).toContain(`comment ${req.id} on "Mail tasks"`);
    expect(annReqs.text).not.toContain("not yours");
    expect(annReqs.text).not.toContain("no request here");
    // ben is in the group, so the team request is his Claude's too
    expect((await tool(ben.pat, "list_comments", { for_claude: true })).text).toContain("DKIM rotation");

    const reply = await tool(ann.pat, "add_comment", { slug: team, body: "Added \"DKIM rotation\".", reply_to: req.id });
    expect(reply.text).toContain(`Replied in thread ${req.id}`);
    const listed = (await comments(team, ann.token)).data.comments;
    expect(listed[1]).toMatchObject({ via: "claude", parent_id: req.id });
    expect((await notifications(ben.token)).some((n: Json) => n.comment_id === listed[1].id && n.reason === "reply")).toBe(true);

    expect((await tool(ann.pat, "resolve_comment", { id: req.id })).text).toContain(`Resolved thread ${req.id}`);
    expect((await tool(ann.pat, "list_comments", { for_claude: true })).text).toContain("1 open @claude request:");

    const thread = await tool(ben.pat, "list_comments", { slug: team });
    expect(thread.text).toContain("No open comments");
    expect(thread.text).toContain("1 resolved");
    const all = await tool(ben.pat, "list_comments", { slug: team, include_resolved: true });
    expect(all.text).toContain(`[${req.id}] @${h(ben)}`);
    expect(all.text).toContain("(via Claude)");
    expect(all.text).toContain(`(resolved by @${h(ann)})`);

    // outsiders
    expect((await tool(cat.pat, "list_comments", { slug: team })).isError).toBe(true);
    expect((await tool(cat.pat, "add_comment", { slug: team, body: "hi" })).isError).toBe(true);
    expect((await tool(cat.pat, "resolve_comment", { id: req.id })).isError).toBe(true);
    expect((await tool(ann.pat, "list_comments", {})).isError).toBe(true);
    // a request on cat's own paste is cat's, whoever wrote it
    expect((await tool(cat.pat, "list_comments", { for_claude: true, days: 1 })).text).toContain("@claude not yours");
    expect((await tool(cat.pat, "list_comments", { for_claude: true, days: 0 })).isError).toBe(true);
  });
});
