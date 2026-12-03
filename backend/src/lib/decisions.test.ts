import { describe, it, expect, beforeAll } from "bun:test";
import { call, signupWithToken, slugFrom, tool, uid, type Json } from "../test/helpers.js";
import { insertEntry, logHeader, normalizeProject, renderDecision, splitEntries, validateDecision } from "./decisions.js";

describe("decision log helpers", () => {
  it("normalises project names to a forgiving key", () => {
    const a = normalizeProject("  Mail-Server ");
    const b = normalizeProject("mail server");
    expect(a.ok && b.ok && a.key === b.key).toBe(true);
    expect(a.ok && a.name).toBe("Mail-Server");
    expect(normalizeProject("").ok).toBe(false);
    expect(normalizeProject("---").ok).toBe(false);
    expect(normalizeProject("x".repeat(101)).ok).toBe(false);
    expect(normalizeProject(3).ok).toBe(false);
  });

  it("validates fields", () => {
    expect(validateDecision({ title: "t", decision: "d" }).ok).toBe(false);
    expect(validateDecision({ title: "t", decision: "d", why: "w", options: "a" }).ok).toBe(false);
    expect(validateDecision({ title: "t", decision: "d", why: "w", options: Array(11).fill("o") }).ok).toBe(false);
    const ok = validateDecision({ title: " A  b ", decision: "d", why: "w", options: [" x ", ""] });
    expect(ok.ok && ok.decision.title).toBe("A b");
    expect(ok.ok && ok.decision.options).toEqual(["x"]);
  });

  it("renders an entry with optional sections", () => {
    const md = renderDecision({ title: "Use SES", decision: "SES", why: "cheap", options: ["SES", "Postmark"] }, "nay", Date.UTC(2026, 11, 3) / 1000);
    expect(md.startsWith("## 2026-12-03 — Use SES")).toBe(true);
    expect(md).toContain("**Options considered:**\n- SES\n- Postmark");
    expect(md).not.toContain("**Context:**");
    expect(md).toContain("_Recorded by @nay_");
  });

  it("inserts newest first, below the header", () => {
    let c = logHeader("p");
    c = insertEntry(c, "## one\n\nbody");
    c = insertEntry(c, "## two\n\nbody");
    expect(splitEntries(c).map((e) => e.split("\n")[0])).toEqual(["## two", "## one"]);
    expect(c.startsWith("# Decisions: p")).toBe(true);
    expect(splitEntries(logHeader("p"))).toEqual([]);
    // a log whose header was deleted by hand still works
    expect(insertEntry("## old", "## new")).toBe("## new\n\n## old");
  });
});

describe("decision log MCP tools", () => {
  let ann: Awaited<ReturnType<typeof signupWithToken>>;
  let ben: Awaited<ReturnType<typeof signupWithToken>>;
  let cat: Awaited<ReturnType<typeof signupWithToken>>;
  const base = { title: "Use a secondary relay", decision: "Risky mail goes via relay B", why: "Protects relay A's reputation" };

  beforeAll(async () => {
    ann = await signupWithToken("ann");
    ben = await signupWithToken("ben");
    cat = await signupWithToken("cat");
  });

  it("starts a private log, then adds newest-first entries to the same paste", async () => {
    const first = await tool(ann.pat, "record_decision", { project: "Mail Hardening", ...base, options: ["one relay", "two relays"] });
    expect(first.isError).toBe(false);
    expect(first.text).toContain('Started your private log "Decisions: Mail Hardening" (1 decision)');
    const slug = slugFrom(first.text);

    const second = await tool(ann.pat, "record_decision", { project: "mail-hardening", title: "Forwarding off by default", decision: "off", why: "abuse" });
    expect(second.text).toContain("Added to your private log");
    expect(second.text).toContain("(2 decisions)");
    expect(slugFrom(second.text)).toBe(slug);

    const doc = (await call("GET", `/api/documents/${slug}`, undefined, ann.token)).data.doc;
    expect(doc.privacy).toBe("private");
    expect(doc.language).toBe("markdown");
    expect(doc.content.indexOf("Forwarding off by default")).toBeLessThan(doc.content.indexOf("Use a secondary relay"));

    const read = await tool(ann.pat, "list_decisions", { project: "MAIL_HARDENING", limit: 1 });
    expect(read.text).toContain("Forwarding off by default");
    expect(read.text).not.toContain("Use a secondary relay");
    expect(read.text).toContain("1 older");

    // other people can't see it
    expect((await call("GET", `/api/documents/${slug}`, undefined, ben.token)).status).toBe(403);
    expect((await tool(ben.pat, "list_decisions", { project: "mail hardening" })).text).toContain("No personal decision log");
    expect((await tool(ben.pat, "list_decisions")).text).toContain("No decision logs yet");
  });

  it("keeps the hand-edited version when adding (no lost edits)", async () => {
    const r = await tool(ann.pat, "record_decision", { project: "edits", ...base });
    const slug = slugFrom(r.text);
    const doc = (await call("GET", `/api/documents/${slug}`, undefined, ann.token)).data.doc;
    await call("PATCH", `/api/documents/${slug}`, { content: `${doc.content}\n\nHand-written note`, expected_updated_at: doc.updated_at }, ann.token);
    await tool(ann.pat, "record_decision", { project: "edits", title: "Later", decision: "d", why: "w" });
    const after = (await call("GET", `/api/documents/${slug}`, undefined, ann.token)).data.doc.content;
    expect(after).toContain("Hand-written note");
    expect(after).toContain("Later");
  });

  it("group logs are shared with members only", async () => {
    const gslug = `dec-${uid()}`;
    const g = await call("POST", "/api/groups", { name: `Decide ${gslug}`, slug: gslug }, ann.token);
    const groupId = g.data.group.id as number;
    // ben joins by invite code
    const inv = await call("POST", `/api/groups/${gslug}/invites`, { max_uses: 1 }, ann.token);
    expect((await call("POST", `/api/groups/join/${inv.data.code}`, undefined, ben.token)).status).toBe(200);

    const r = await tool(ann.pat, "record_decision", { project: "relay", group: gslug, ...base });
    expect(r.text).toContain("shared log");
    const slug = slugFrom(r.text);
    const doc = (await call("GET", `/api/documents/${slug}`, undefined, ben.token)).data.doc;
    expect(doc.privacy).toBe("group");
    expect(doc.group_id).toBe(groupId);

    // a member adds to the same log
    const b = await tool(ben.pat, "record_decision", { project: "Relay", group: gslug, title: "Ben's call", decision: "d", why: "w" });
    expect(slugFrom(b.text)).toBe(slug);
    expect((await tool(ann.pat, "list_decisions", { project: "relay", group: gslug })).text).toContain(`_Recorded by @${(ben.user as Json).handle}_`);
    const listed = await tool(ben.pat, "list_decisions");
    expect(listed.text).toContain(`relay — group Decide ${gslug}`);
    expect(listed.text).toContain("2 decisions");

    // the personal log of the same name is separate
    expect((await tool(ann.pat, "list_decisions", { project: "relay" })).text).toContain("No personal decision log");

    // non-members can't read or write it
    expect((await tool(cat.pat, "record_decision", { project: "relay", group: gslug, ...base })).isError).toBe(true);
    expect((await tool(cat.pat, "list_decisions", { project: "relay", group: gslug })).isError).toBe(true);
    expect((await tool(cat.pat, "list_decisions")).text).toContain("No decision logs yet");
  });

  it("recreates a log whose paste was deleted", async () => {
    const r = await tool(cat.pat, "record_decision", { project: "temp", ...base });
    await call("DELETE", `/api/documents/${slugFrom(r.text)}`, undefined, cat.token);
    const again = await tool(cat.pat, "record_decision", { project: "temp", ...base });
    expect(again.text).toContain("Started");
    expect(slugFrom(again.text)).not.toBe(slugFrom(r.text));
  });

  it("rejects bad input", async () => {
    expect((await tool(ann.pat, "record_decision", { project: "", ...base })).isError).toBe(true);
    expect((await tool(ann.pat, "record_decision", { project: "p", title: "t", decision: "d" })).isError).toBe(true);
    expect((await tool(ann.pat, "record_decision", { project: "p", ...base, group: "no-such-group" })).isError).toBe(true);
  });
});
