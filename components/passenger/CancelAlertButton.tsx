"use client";

import { useEffect, useRef } from "react";
import { cancelRideAlert } from "@/app/(app)/(passenger)/actions";
import { ConfirmAction, type ConfirmItem } from "@/components/ui/ConfirmAction";

// "ביטול ההתראה" on one of her alerts (spec C11, docs/CANCELLATION-SPEC.md #2),
// asking first in a pop-up that names it (`item`). When she came from the
// email's "הסרת ההתראה" link, this is the alert it named: its row is
// highlighted and scrolled into view, and focus waits on this button. Nothing
// is cancelled until she confirms.
export function CancelAlertButton({ alertId, item, highlighted = false }: { alertId: string; item: ConfirmItem; highlighted?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!highlighted) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    ref.current?.closest(".activity-row")?.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "center" });
    ref.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [highlighted]);

  return (
    // Only a handle on the button, for the focus above; it takes no space.
    <span ref={ref} style={{ display: "contents" }}>
      <ConfirmAction
        verb="cancel"
        label="ביטול ההתראה"
        question="לבטל את ההתראה?"
        item={item}
        note="לא יישלחו לך עוד מיילים עליה."
        // On success the action reloads "ההתראות שלי" with its notice.
        onConfirm={() => cancelRideAlert(alertId)}
      />
    </span>
  );
}
