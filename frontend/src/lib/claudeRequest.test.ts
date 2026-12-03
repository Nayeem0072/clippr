import { describe, it, expect } from "bun:test";
import { claudeReplyNote, mentionsClaude } from "./claudeRequest";

describe("claudeRequest", () => {
  it("matches @claude as a word only", () => {
    expect(mentionsClaude("@claude can you discuss this?")).toBe(true);
    expect(mentionsClaude("hey @Claude")).toBe(true);
    expect(mentionsClaude("bob@claude.ai")).toBe(false);
    expect(mentionsClaude("@claudette")).toBe(false);
    expect(mentionsClaude("@claude-bot")).toBe(false);
  });
  it("says whose Claude will reply", () => {
    expect(claudeReplyNote(true)).toContain("next time you open a Claude session");
    expect(claudeReplyNote(false)).toContain("paste's owner will see this request");
  });
});
