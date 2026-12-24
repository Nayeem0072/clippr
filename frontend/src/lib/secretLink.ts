/** Limits for secret links; the server's are in backend/src/lib/secretLinks.ts. */
export const MAX_LINK_DAYS = 365;
export const DEFAULT_LINK_DAYS = "7";
export const MAX_REQUEST_NAME = 60;
export const MAX_REQUEST_MESSAGE = 500;

/** The "Who can see it" choice that makes a private paste with a secret link. Only new pastes offer it. */
export const LINK_PRIVACY = "link";

/** What was typed as a number of days, or null if it isn't a whole number from 1 to MAX_LINK_DAYS. */
export function parseLinkDays(text: string): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const n = Number(text);
  return n >= 1 && n <= MAX_LINK_DAYS ? n : null;
}

export const secretLinkUrl = (key: string, origin = window.location.origin) => `${origin}/s/${key}`;

export const isLinkOpen = (expiresAt: number, nowMs = Date.now()) => expiresAt * 1000 > nowMs;
