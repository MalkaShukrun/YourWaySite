"use client";

import { useState, useTransition } from "react";
import { archiveRoute } from "@/app/(app)/(driver)/actions";
import { ConfirmInline } from "@/components/ui/ConfirmInline";
import { Toast } from "@/components/ui/Toast";

// Asks once — reminding the driver to check for upcoming bookings and tell
// those passengers — then stops offering the route. A leg of a return trip
// offers to remove its partner too, checked by default (docs/RETURN-TRIP-SPEC.md
// §5.7): `partnerLabel` names it ("נסיעת החזור"); none when it can't be removed.
export function ArchiveRouteButton({ routeId, partnerLabel }: { routeId: string; partnerLabel?: string }) {
  const [confirming, setConfirming] = useState(false);
  const [withPartner, setWithPartner] = useState(true);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  if (!confirming) {
    return <button className="btn btn-ghost" onClick={() => setConfirming(true)}>הסרת המסלול</button>;
  }
  return (
    <>
      <p className="form-alert archive-warning" role="alert">
        לפני ההסרה, ודאי שאין נוסעות רשומות לאחד התאריכים הקרובים. אם יש — עדכני אותן על השינוי.
      </p>
      {partnerLabel && (
        <label className="check-row">
          <input type="checkbox" checked={withPartner} onChange={(event) => setWithPartner(event.target.checked)} />
          <span>להסיר גם את {partnerLabel}</span>
        </label>
      )}
      <ConfirmInline
        question="להסיר את המסלול?"
        confirmLabel="כן, להסיר"
        pendingLabel="מסיר..."
        pending={pending}
        onConfirm={() =>
          startTransition(async () => {
            const result = await archiveRoute(routeId, Boolean(partnerLabel) && withPartner);
            if (result.error) setError(result.error);
          })
        }
        onCancel={() => setConfirming(false)}
      />
      <Toast message={error} />
    </>
  );
}
