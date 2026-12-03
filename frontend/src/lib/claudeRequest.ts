/**
 * "@claude" in a comment leaves a request for Claude. Nothing runs at once: the MCP server lists
 * open requests when a Claude session connects. The commenter's own Claude handles their requests
 * straight away (if they can edit the paste); requests by others go to the paste's editors, whose
 * Claude offers to handle them.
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
    : "The paste's owner will see this request the next time they open a Claude session connected to clippr.";
}
