import type { BeforeSendEvent } from "@vercel/analytics/react";

/**
 * Remove secrets from a URL before it goes to Vercel Analytics:
 * - the query string and hash (search terms, OAuth `state`/`code_challenge`, `?next=`)
 * - group invite codes in `/join/:code`, which let anyone holding them join the group
 * - secret link keys in `/s/:key`, which let anyone holding them read the paste.
 */
export function scrubAnalyticsUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return raw;
  }
  url.search = "";
  url.hash = "";
  url.pathname = url.pathname.replace(/^\/join\/[^/]+/, "/join/[code]").replace(/^\/s\/[^/]+/, "/s/[key]");
  return url.toString();
}

export function analyticsBeforeSend(event: BeforeSendEvent): BeforeSendEvent {
  return { ...event, url: scrubAnalyticsUrl(event.url) };
}
