import { useEffect, useSyncExternalStore } from "react";
import { currentTip, requestTip, subscribeTips } from "../lib/tips";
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
