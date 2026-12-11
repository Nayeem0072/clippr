import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { focusApi } from "../../api/focus";
import { PIN_CHOICES, pinExpiry, pinLabel, type PinChoice } from "../../lib/focus";
import { Button } from "../ui/Button";
import { DockButton } from "../ui/IconDock";
import { useToast } from "../ui/Toast";
import { PinIcon } from "./PinIcon";

type Props = {
  slug: string;
  /** Icon-only, for list rows. */
  compact?: boolean;
  /** Icon-only, inside an `IconDock` (DocPage). */
  dock?: boolean;
  /** The pin as the caller already knows it (a list row): skips fetching it. */
  known?: { expires_at: number | null } | null;
  title?: string;
};

/** Pin a paste to the top of Focus for today, a week, or until unpinned (DocPage, Activities rows). */
export function PinButton({ slug, compact = false, dock = false, known, title }: Props) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  const { data } = useQuery({
    queryKey: ["focus-pin", slug],
    queryFn: () => focusApi.getPin(slug),
    staleTime: 30_000,
    enabled: known === undefined,
  });
  const pinned = known !== undefined ? !!known : (data?.pinned ?? false);
  const expiresAt = known !== undefined ? (known?.expires_at ?? null) : (data?.expires_at ?? null);


  const done = (msg: string) => {
    qc.invalidateQueries({ queryKey: ["focus"] });
    setOpen(false);
    toast(msg, "success");
  };
  const pin = useMutation({
    mutationFn: (choice: PinChoice) => focusApi.pin(slug, pinExpiry(choice)),
    onSuccess: (r) => {
      qc.setQueryData(["focus-pin", slug], r);
      done(pinLabel(r.expires_at));
    },
    onError: (err: any) => toast(err.message ?? "Could not pin", "error"),
  });
  const unpin = useMutation({
    mutationFn: () => focusApi.unpin(slug),
    onSuccess: () => {
      qc.setQueryData(["focus-pin", slug], { pinned: false, expires_at: null });
      done("Unpinned");
    },
    onError: (err: any) => toast(err.message ?? "Could not unpin", "error"),
  });

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className={`pin-menu-wrap${compact ? " compact" : ""}${open ? " open" : ""}`}>
      {dock ? (
        <DockButton
          label={pinned ? pinLabel(expiresAt) : "Pin to Focus"}
          active={pinned}
          loading={pin.isPending || unpin.isPending}
          onClick={() => setOpen((o) => !o)}
          aria-haspopup="menu"
          aria-expanded={open}
        >
          <PinIcon filled={pinned} size={15} />
        </DockButton>
      ) : compact ? (
        <button
          type="button"
          className={`paste-row-pin${pinned ? " on" : ""}`}
          disabled={pin.isPending || unpin.isPending}
          onClick={() => setOpen((o) => !o)}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={pinned ? `${pinLabel(expiresAt)}: ${title ?? "paste"}. Change or unpin` : `Pin ${title ?? "paste"} to Focus`}
          title={pinned ? pinLabel(expiresAt) : "Pin to Focus"}
        >
          <PinIcon filled={pinned} size={13} />
        </button>
      ) : (
        <Button
          variant="ghost"
          size="sm"
          loading={pin.isPending || unpin.isPending}
          onClick={() => setOpen((o) => !o)}
          aria-haspopup="menu"
          aria-expanded={open}
          title="Keep this paste at the top of Focus"
        >
          <PinIcon filled={pinned} />
          {pinned ? pinLabel(expiresAt) : "Pin"}
        </Button>
      )}
      {open && (
        <div className="pin-menu" role="menu" aria-label="Pin to Focus">
          <p className="pin-menu-label">Pin to Focus</p>
          {PIN_CHOICES.map((c) => (
            <button key={c.id} type="button" role="menuitem" className="pin-menu-item" onClick={() => pin.mutate(c.id)}>
              {c.label}
            </button>
          ))}
          {pinned && (
            <button type="button" role="menuitem" className="pin-menu-item danger" onClick={() => unpin.mutate()}>
              Unpin
            </button>
          )}
        </div>
      )}
    </div>
  );
}
