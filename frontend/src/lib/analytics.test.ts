import { describe, expect, test } from "bun:test";
import { scrubAnalyticsUrl } from "./analytics";

describe("scrubAnalyticsUrl", () => {
  test("drops the query string and hash", () => {
    expect(scrubAnalyticsUrl("https://clippr.app/search?q=secret#top")).toBe("https://clippr.app/search");
    expect(scrubAnalyticsUrl("https://clippr.app/oauth/authorize?client_id=x&state=y")).toBe("https://clippr.app/oauth/authorize");
  });

  test("hides group invite codes", () => {
    expect(scrubAnalyticsUrl("https://clippr.app/join/abc123")).toBe("https://clippr.app/join/[code]");
    expect(scrubAnalyticsUrl("https://clippr.app/join/abc123?x=1")).toBe("https://clippr.app/join/[code]");
  });

  test("hides secret link keys", () => {
    expect(scrubAnalyticsUrl("https://clippr.app/s/abc123?x=1")).toBe("https://clippr.app/s/[key]");
    expect(scrubAnalyticsUrl("https://clippr.app/search")).toBe("https://clippr.app/search");
  });

  test("leaves other paths alone", () => {
    expect(scrubAnalyticsUrl("https://clippr.app/docs/AbC123")).toBe("https://clippr.app/docs/AbC123");
    expect(scrubAnalyticsUrl("https://clippr.app/joiner")).toBe("https://clippr.app/joiner");
  });

  test("returns unparseable input unchanged", () => {
    expect(scrubAnalyticsUrl("not a url")).toBe("not a url");
  });
});
