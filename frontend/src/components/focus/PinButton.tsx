import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { focusApi } from "../../api/focus";
import { PIN_CHOICES, pinExpiry, pinLabel, type PinChoice } from "../../lib/focus";
import { Button } from "../ui/Button";
import { useToast } from "../ui/Toast";
import { PinIcon } from "./FocusList";

/** DocPage action: pin a paste to the top of Focus for today, a week, or until unpinned. */
export function PinButton({ slug }: { slug: string }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  const { data } = useQuery({
    queryKey: ["focus-pin", slug],
    queryFn: () => focusApi.getPin(slug),
    staleTime: 30_000,
  });
  const pinned = data?.pinned ?? false;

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
    <div ref={wrapRef} className="pin-menu-wrap">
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
        {pinned ? pinLabel(data!.expires_at) : "Pin"}
      </Button>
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
