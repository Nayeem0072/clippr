import { describe, it, expect } from "bun:test";
import { SETTINGS_SECTIONS, parseSection } from "./settingsSections";

describe("parseSection", () => {
  it("returns a known section and falls back to Profile", () => {
    expect(parseSection("claude")).toBe("claude");
    expect(parseSection("appearance")).toBe("appearance");
    expect(parseSection(null)).toBe("profile");
    expect(parseSection("")).toBe("profile");
    expect(parseSection("nope")).toBe("profile");
  });

  it("has unique ids, Profile first", () => {
    const ids = SETTINGS_SECTIONS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids[0]).toBe("profile");
  });
});
