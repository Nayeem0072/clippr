export function cn(...classes: (string | undefined | null | false)[]): string {
  return classes.filter(Boolean).join(" ");
}

export function formatDate(unixTs: number): string {
  return new Date(unixTs * 1000).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/** "Dec 28, 2026, 5:30 PM", in the viewer's time zone. */
export function formatDateTime(unixTs: number): string {
  return new Date(unixTs * 1000).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}

export function formatRelative(unixTs: number): string {
  const diff = Date.now() / 1000 - unixTs;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`;
  return formatDate(unixTs);
}

export function truncate(str: string, maxLen: number): string {
  return str.length > maxLen ? str.slice(0, maxLen) + "…" : str;
}

/** "32m ago", "3d ago", then "Nov 26" (year only when it isn't this year): fits the narrow date column. */
export function shortWhen(ts: number): string {
  if (Date.now() / 1000 - ts < 7 * 86400) return formatRelative(ts);
  const d = new Date(ts * 1000);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString("en-US", sameYear ? { month: "short", day: "numeric" } : { month: "short", year: "numeric" });
}
