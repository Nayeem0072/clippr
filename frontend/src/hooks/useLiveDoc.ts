import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { docsApi, type DocEditor } from "../api/documents";
import { ApiError } from "../api/client";

const POLL_MS = 5_000;

/**
 * Keeps an open paste fresh: polls `/latest` every few seconds while the tab is visible (and
 * right away when it becomes visible again). Returns who else is editing it.
 *
 * With `apply`, a newer version replaces the cached `["doc", slug]` so views update in place.
 * Editors pass `apply: false`: replacing the cache would reset their draft.
 * It never refetches the full GET, which would count a view.
 */
export function useLiveDoc(
  slug: string | null | undefined,
  updatedAt: number | undefined,
  { enabled = true, apply = true }: { enabled?: boolean; apply?: boolean } = {}
): DocEditor[] {
  const qc = useQueryClient();
  const [editors, setEditors] = useState<DocEditor[]>([]);
  // Read the latest values inside the timer without restarting it on every change.
  // Versions only go up, so poll from the newest we know: the cached one or the last one seen
  // (editors don't apply what they see, so the cached one stays at the version they loaded).
  const since = useRef(updatedAt);
  since.current = Math.max(updatedAt ?? 0, since.current ?? 0) || updatedAt;
  const applyRef = useRef(apply);
  applyRef.current = apply;

  const active = enabled && !!slug && updatedAt !== undefined;

  useEffect(() => {
    if (!active || !slug) {
      setEditors([]);
      return;
    }
    let stopped = false;
    let inFlight = false;

    const poll = async () => {
      if (stopped || inFlight || document.visibilityState !== "visible" || since.current === undefined) return;
      inFlight = true;
      try {
        const res = await docsApi.latest(slug, since.current);
        if (stopped) return;
        setEditors(res.editors);
        if (res.changed && res.doc) {
          since.current = res.doc.updated_at;
          if (applyRef.current) qc.setQueryData(["doc", slug], { doc: res.doc });
        }
      } catch (e) {
        // Deleted, or no longer visible to us: stop and let the page show its error state.
        if (e instanceof ApiError && (e.status === 403 || e.status === 404)) {
          stopped = true;
          qc.invalidateQueries({ queryKey: ["doc", slug] });
        }
        // Network blips: try again on the next tick.
      } finally {
        inFlight = false;
      }
    };

    const timer = window.setInterval(poll, POLL_MS);
    const onVisible = () => { if (document.visibilityState === "visible") poll(); };
    document.addEventListener("visibilitychange", onVisible);
    poll();
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [active, slug, qc]);

  return editors;
}
