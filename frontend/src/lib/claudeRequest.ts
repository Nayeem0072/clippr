/**
 * "@claude" in a comment leaves a request for Claude. Nothing runs at once: Claude sees open
 * requests the next time someone who can edit the paste starts a Claude session connected to
 * clippr (the MCP server lists them when the session connects), and replies in the thread then.
 */

/** Same rule as the backend (lib/comments.ts): "@claude" as a word, not part of an email or a longer handle. */
export function mentionsClaude(body: string): boolean {
  return /(^|[^\w@.-])@claude(?![\w-])/i.test(body);
}

/**
 * What to tell the commenter. `canEdit`: they can edit the paste, so their own Claude picks it up;
 * otherwise it's the paste owner's (or, on a group paste, a member's) Claude.
 */
export function claudeReplyNote(canEdit: boolean): string {
  return canEdit
    ? "Claude will reply to this comment the next time you open a Claude session connected to clippr."
    : "Claude will reply to this comment the next time the paste's owner opens a Claude session connected to clippr.";
}
