import { useEffect, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { tokensApi } from "../api/tokens";
import { currentTip, loadTipState, requestTip, subscribeTips } from "../lib/tips";
import { useIsMobile } from "./useIsMobile";

/** Asks, in order, for a page's tips once the page has opened (and `ready` is true); at most one shows. */
export function usePageTip(ids: string[], ready = true) {
  const mobile = useIsMobile();
  const key = ids.join(",");
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => key.split(",").forEach((id) => requestTip(id, mobile)), 800);
    return () => clearTimeout(t);
  }, [key, ready, mobile]);
}

export function useCurrentTip() {
  return useSyncExternalStore(subscribeTips, currentTip);
}

/**
 * The "connect-claude" tip id while the user has no API token or connected app, else nothing.
 * Only asks the server while that tip could still show.
 */
export function useConnectClaudeTip(): string[] {
  const state = loadTipState();
  const { data } = useQuery({
    queryKey: ["api-tokens", "any"],
    queryFn: () => tokensApi.list(1, 1),
    enabled: !state.off && !state.seen.includes("connect-claude"),
    staleTime: 5 * 60_000,
  });
  return data?.total === 0 ? ["connect-claude"] : [];
}
