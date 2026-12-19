import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}

/** A panel that slides up from the bottom of the screen (phones). Escape or the backdrop closes it. */
export function BottomSheet({ open, onClose, title, children }: BottomSheetProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && onClose();
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div className="bottom-sheet-layer">
      <div className="bottom-sheet-backdrop" onClick={onClose} aria-hidden="true" />
      <div ref={ref} className="bottom-sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <span className="bottom-sheet-grip" aria-hidden="true" />
        <h2 className="bottom-sheet-title">{title}</h2>
        {children}
      </div>
    </div>,
    document.body
  );
}
