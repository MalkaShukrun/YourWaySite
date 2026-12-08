"use client";

import { useState, useTransition } from "react";
import { cancelRideForDate } from "@/app/(app)/(driver)/actions";
import { ConfirmInline } from "@/components/ui/ConfirmInline";
import { Toast } from "@/components/ui/Toast";

type RideRef = { routeId: string; date: string };

// "Cancel ride for this date only" (SRS §6.1). Passengers see it as
// cancelled, so it asks first and can't be undone. Success needs no message:
// the card is marked cancelled in its place. A leg of a return trip whose
// partner runs that day offers to cancel the partner too, checked by default
// (docs/RETURN-TRIP-SPEC.md §5.8): `partner.label` names it ("נסיעת החזור").
export function CancelForDateButton({ routeId, date, partner }: RideRef & { partner?: { routeId: string; label: string } }) {
  const [confirming, setConfirming] = useState(false);
  const [withPartner, setWithPartner] = useState(true);
  const [toast, setToast] = useState({ message: "", id: 0 });
  const [pending, startTransition] = useTransition();

  const cancel = () =>
    startTransition(async () => {
      const result = await cancelRideForDate(routeId, date, partner && withPartner ? partner.routeId : null);
      if (result.error) setToast((t) => ({ id: t.id + 1, message: result.error }));
      setConfirming(false);
    });

  return (
    <>
      {confirming ? (
        <span className="cancel-date-confirm">
          {partner && (
            <label className="check-row">
              <input type="checkbox" checked={withPartner} onChange={(event) => setWithPartner(event.target.checked)} />
              <span>לבטל גם את {partner.label} באותו יום</span>
            </label>
          )}
          <ConfirmInline
            question="לבטל את הנסיעה? אי אפשר להחזיר אותה."
            confirmLabel="כן, לבטל"
            pendingLabel="מבטל..."
            pending={pending}
            onConfirm={cancel}
            onCancel={() => setConfirming(false)}
          />
        </span>
      ) : (
        <button className="btn btn-ghost" onClick={() => setConfirming(true)}>ביטול הנסיעה לתאריך זה בלבד</button>
      )}
      <Toast message={toast.message} id={toast.id} />
    </>
  );
}
