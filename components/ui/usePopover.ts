"use client";

import { useEffect, useRef, useState } from "react";

// Open/close state for a trigger + floating panel: closes on an outside
// click or Escape. Put `ref` on the element that wraps both. Escape pressed
// inside the panel puts focus back on the trigger (the first element with
// aria-expanded), since the element that had it goes with the panel.
export function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (ref.current?.contains(document.activeElement)) ref.current.querySelector<HTMLElement>("[aria-expanded]")?.focus();
      setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return { open, setOpen, ref };
}
