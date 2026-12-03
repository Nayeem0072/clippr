import { describe, it, expect } from "bun:test";
import { askClaudePrompt, askClaudeUrl } from "./askClaude";

describe("askClaude", () => {
  const prompt = askClaudePrompt({ site: "https://clippr.example/", slug: "7RCvTmV4", title: 'Mail "hardening"', commentId: 42 });

  it("names the comment, paste and the tools to use", () => {
    expect(prompt).toContain('clippr comment 42 on the paste "Mail "hardening"" (slug 7RCvTmV4): https://clippr.example/docs/7RCvTmV4#comment-42');
    expect(prompt).toContain('list_comments (slug "7RCvTmV4")');
    expect(prompt).toContain("add_comment (reply_to 42)");
    expect(prompt).toContain("resolve_comment");
  });

  it("builds a claude.ai new-chat link with the prompt encoded", () => {
    const url = askClaudeUrl(prompt);
    expect(url.startsWith("https://claude.ai/new?q=")).toBe(true);
    expect(decodeURIComponent(url.split("?q=")[1])).toBe(prompt);
    expect(url).not.toContain(" ");
    expect(url).not.toContain("#");
  });
});
