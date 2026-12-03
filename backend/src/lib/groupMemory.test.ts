import { describe, it, expect, beforeAll } from "bun:test";
import { call, signupWithToken, slugFrom, tool, uid, type Json } from "../test/helpers.js";

let ann: Awaited<ReturnType<typeof signupWithToken>>;
let ben: Awaited<ReturnType<typeof signupWithToken>>;
let cat: Awaited<ReturnType<typeof signupWithToken>>;
let gslug: string;
let groupId: number;
const h = (u: { user: Json }) => u.user.handle as string;

beforeAll(async () => {
  ann = await signupWithToken("ann");
  ben = await signupWithToken("ben");
  cat = await signupWithToken("cat");
  gslug = `gm-${uid()}`;
  const g = await call("POST", "/api/groups", { name: `Team ${gslug}`, slug: gslug }, ann.token);
  groupId = g.data.group.id;
  const inv = await call("POST", `/api/groups/${gslug}/invites`, { max_uses: 1 }, ann.token);
  expect((await call("POST", `/api/groups/join/${inv.data.code}`, undefined, ben.token)).status).toBe(200);
});

describe("group memory", () => {
  it("saves to a group's shared vault that every member can read", async () => {
    const r = await tool(ann.pat, "save_memory", {
      group: gslug,
      title: "Mail relay conventions",
      content: "Risky mail goes through relay B.",
      topic: "projects/mail",
      summary: "Which relay to use",
      tags: ["mail"],
    });
    expect(r.isError).toBe(false);
    expect(r.text).toContain(`to Team ${gslug}'s shared memory`);
    const slug = slugFrom(r.text);

    const doc = (await call("GET", `/api/documents/${slug}`, undefined, ben.token)).data.doc;
    expect(doc).toMatchObject({ privacy: "group", group_id: groupId, language: "markdown" });
    expect(doc.collection.name).toBe("memory");
    expect(doc.collection.group_id).toBe(groupId);

    const idx = await tool(ben.pat, "memory_index", { group: gslug });
    expect(idx.text).toContain(`Shared memory of group Team ${gslug}`);
    expect(idx.text).toContain("Mail relay conventions");
    expect(idx.text).toContain(`@${h(ann)}`); // author shown in group indexes
    expect((await tool(ben.pat, "memory_index", { group: gslug, topic: "mail" })).text).toContain("Memory: projects/mail");

    // the shared index paste is a group paste too
    const indexSlug = idx.text.match(/Index paste: \S+\/docs\/([A-Za-z0-9_-]+)/)![1];
    const index = (await call("GET", `/api/documents/${indexSlug}`, undefined, ben.token)).data.doc;
    expect(index.privacy).toBe("group");
    expect(index.content).toContain("Mail relay conventions");
  });

  it("keeps personal and group vaults apart, and points to group vaults from the personal index", async () => {
    await tool(ben.pat, "save_memory", { title: "Ben's private note", content: "x", topic: "projects/mail" });
    const personal = await tool(ben.pat, "memory_index");
    expect(personal.text).toContain("Ben's private note");
    expect(personal.text).not.toContain("Mail relay conventions");
    expect(personal.text).toContain(`Group memory you can read (memory_index with group): Team ${gslug} (${gslug}, 1 note)`);
    expect((await tool(ann.pat, "memory_index", { group: gslug })).text).not.toContain("Ben's private note");
  });

  it("files topics under the group's existing spelling", async () => {
    const r = await tool(ben.pat, "save_memory", { group: gslug, title: "DKIM keys", content: "rotate yearly", topic: "Projects/Mail" });
    expect(r.text).toContain('Filed under the existing topic "projects/mail"');
  });

  it("any member can update a group note; the index is rebuilt", async () => {
    const r = await tool(ann.pat, "save_memory", { group: gslug, title: "Warm-up", content: "150/day", topic: "projects/mail" });
    const slug = slugFrom(r.text);
    const u = await tool(ben.pat, "update_memory", { slug, append: "## Update\n200/day after week 2", summary: "Warm-up limits" });
    expect(u.isError).toBe(false);
    const doc = (await call("GET", `/api/documents/${slug}`, undefined, ann.token)).data.doc;
    expect(doc.content).toContain("200/day after week 2");
    expect((await tool(ann.pat, "memory_index", { group: gslug })).text).toContain("Warm-up limits");
  });

  it("non-members can't read, save or update group memory", async () => {
    expect((await tool(cat.pat, "memory_index", { group: gslug })).isError).toBe(true);
    expect((await tool(cat.pat, "save_memory", { group: gslug, title: "t", content: "c", topic: "x" })).isError).toBe(true);
    const r = await tool(ann.pat, "save_memory", { group: gslug, title: "Secret plan", content: "c", topic: "x" });
    const u = await tool(cat.pat, "update_memory", { slug: slugFrom(r.text), append: "hijack" });
    expect(u.isError).toBe(true);
    expect(u.text).toContain("Memory not found");
    expect((await tool(cat.pat, "memory_index")).text).not.toContain("Group memory you can read");
  });

  it("reuses one vault per group, and recreates the index if it was deleted", async () => {
    const first = await tool(ann.pat, "memory_index", { group: gslug });
    const second = await tool(ben.pat, "memory_index", { group: gslug });
    const col = (t: string) => t.match(/\(id (\d+)\)/)![1];
    expect(col(first.text)).toBe(col(second.text));
    const cols = (await call("GET", "/api/collections", undefined, ann.token)).data.collections;
    expect(cols.filter((c: Json) => c.group_id === groupId && c.name === "memory")).toHaveLength(1);

    const indexSlug = first.text.match(/Index paste: \S+\/docs\/([A-Za-z0-9_-]+)/)![1];
    expect((await call("DELETE", `/api/documents/${indexSlug}`, undefined, ann.token)).status).toBe(200);
    const again = await tool(ben.pat, "memory_index", { group: gslug });
    expect(again.text).not.toContain(indexSlug);
    expect(again.text).toContain("Mail relay conventions"); // rebuilt from the notes
  });

  it("the index can't be edited through update_memory", async () => {
    const idx = await tool(ann.pat, "memory_index", { group: gslug });
    const indexSlug = idx.text.match(/Index paste: \S+\/docs\/([A-Za-z0-9_-]+)/)![1];
    const u = await tool(ben.pat, "update_memory", { slug: indexSlug, append: "x" });
    expect(u.isError).toBe(true);
    expect(u.text).toContain("maintained automatically");
  });
});
