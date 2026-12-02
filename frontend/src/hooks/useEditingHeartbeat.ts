import { useEffect } from "react";
import { docsApi } from "../api/documents";

const HEARTBEAT_MS = 10_000;

/**
 * While `active`, tells the server "I'm editing this paste" so others see it (the server counts
 * a heartbeat for ~20 s). Says it's done when it stops being active, unmounts, or the page closes.
 */
export function useEditingHeartbeat(slug: string | null | undefined, active: boolean) {
  useEffect(() => {
    if (!active || !slug) return;
    const beat = () => { docsApi.startEditing(slug).catch(() => {}); };
    const stop = () => { docsApi.stopEditing(slug).catch(() => {}); };
    beat();
    const timer = window.setInterval(beat, HEARTBEAT_MS);
    window.addEventListener("pagehide", stop);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pagehide", stop);
      stop();
    };
  }, [slug, active]);
}
