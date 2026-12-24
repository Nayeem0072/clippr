import { describe, expect, test } from "bun:test";
import { isLinkOpen, parseLinkDays, secretLinkUrl } from "./secretLink";

describe("parseLinkDays", () => {
  test("takes whole days from 1 to 365", () => {
    expect(parseLinkDays("1")).toBe(1);
    expect(parseLinkDays(" 30 ")).toBe(30);
    expect(parseLinkDays("365")).toBe(365);
  });
  test("rejects anything else", () => {
    for (const s of ["", " ", "0", "366", "1.5", "-2", "1e2", "abc"]) expect(parseLinkDays(s)).toBeNull();
  });
});

describe("secret link", () => {
  test("has its own address", () => {
    expect(secretLinkUrl("abc", "https://clippr.app")).toBe("https://clippr.app/s/abc");
  });
  test("closes at its expiry time", () => {
    expect(isLinkOpen(100, 99_999)).toBe(true);
    expect(isLinkOpen(100, 100_000)).toBe(false);
  });
});
