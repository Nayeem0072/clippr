import { describe, it, expect } from "bun:test";
import { inLibraryTab, libraryHow, libraryTags, parseLibraryView } from "./library";
import type { LibraryItem } from "../api/library";

const base: LibraryItem = {
  slug: "s", title: "T", language: "text", privacy: "public", group_id: null, owner_handle: "kim", owner_display: null,
  at: 1, sent: null, senders: 0, shared: null, saved_at: null, unread: false, mine: false,
};
const sent = { by_handle: "rahim", by_display: null, message: "hi", at: 1 };

describe("parseLibraryView", () => {
  it("accepts known tabs and falls back to all", () => {
    expect(parseLibraryView("saved")).toBe("saved");
    expect(parseLibraryView("shared")).toBe("shared");
    expect(parseLibraryView("unread")).toBe("shared"); // unread pastes lead the Shared tab
    expect(parseLibraryView(null)).toBe("all");
    expect(parseLibraryView("nope")).toBe("all");
  });
});

describe("inLibraryTab", () => {
  it("puts your own and saved pastes under All, sends and shares under Shared", () => {
    expect(inLibraryTab({ ...base, mine: true }, "all")).toBe(true);
    expect(inLibraryTab({ ...base, saved_at: 3 }, "all")).toBe(true);
    expect(inLibraryTab({ ...base, sent, senders: 1, unread: true }, "all")).toBe(false);
    expect(inLibraryTab({ ...base, sent, senders: 1, unread: true }, "shared")).toBe(true);
    expect(inLibraryTab({ ...base, sent, senders: 1, unread: true }, "unread")).toBe(true);
    expect(inLibraryTab({ ...base, mine: true }, "saved")).toBe(false);
  });
});

describe("libraryTags", () => {
  it("lists how a paste got here, with an accent Unread badge first", () => {
    expect(libraryTags({ ...base, sent, senders: 1, saved_at: 5 })).toEqual([
      { label: "Sent", accent: false },
      { label: "Saved", accent: false },
    ]);
    expect(libraryTags({ ...base, sent, senders: 1, unread: true })).toEqual([
      { label: "Unread", accent: true },
      { label: "Sent", accent: false },
    ]);
    expect(libraryTags({ ...base, shared: { by_handle: "t", by_display: null, at: 1 } }).map((t) => t.label)).toEqual(["Shared privately"]);
  });
});

describe("libraryHow", () => {
  it("names the sender, and how many others sent it", () => {
    expect(libraryHow({ ...base, sent, senders: 1 })).toBe("@rahim sent you this");
    expect(libraryHow({ ...base, sent, senders: 2 })).toBe("@rahim and 1 other sent you this");
    expect(libraryHow({ ...base, sent, senders: 4, saved_at: 3 })).toBe("@rahim and 3 others sent you this · you saved it");
  });

  it("describes private shares and saved pastes", () => {
    expect(libraryHow({ ...base, shared: { by_handle: "tanvir", by_display: null, at: 1 } })).toBe("@tanvir shared it privately with you");
    expect(libraryHow({ ...base, saved_at: 2 })).toBe("by @kim · you saved it");
    expect(libraryHow({ ...base, saved_at: 2 }, "kim")).toBe("yours · you saved it");
    expect(libraryHow({ ...base, mine: true })).toBe("yours");
  });
});
