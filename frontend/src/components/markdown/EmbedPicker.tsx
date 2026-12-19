import { useRef } from "react";
import { PastePicker } from "../mux/PastePicker";

const NONE = new Set<string>();

/** Picks a paste to embed. `onCancel` runs when it closes without a pick. */
export function EmbedPicker({ open, onPick, onCancel }: { open: boolean; onPick: (slug: string) => void; onCancel: () => void }) {
  const picked = useRef(false);
  return (
    <PastePicker
      open={open}
      title="Embed a paste"
      openSlugs={NONE}
      note="Readers who can't see a paste you embed get a locked box instead."
      onPick={(slug) => {
        picked.current = true;
        onPick(slug);
      }}
      onClose={() => {
        if (!picked.current) onCancel();
        picked.current = false;
      }}
    />
  );
}
